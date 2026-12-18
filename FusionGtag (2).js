// Multiplayer mod menu for GorillaLocomotion-WebXR
// Put this file next to the game’s .html file and name it FusionGtag.js.
// VR: press A (right controller) to open the menu, tap buttons with your hands.
// Voice chat: your mic starts OFF. Turn it on with the Mic button.
// Desktop: press P to show or hide the panel.
(() => {
  if (window.__GTMP) return;
  window.__GTMP = true;

  const PEER_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
  const PREFIX = 'gtwx-mp-';
  const MAX_PLAYERS = 10;
  const COLORS = ['#e5484d', '#30a46c', '#8e4ec6', '#f76b15', '#0090ff', '#d6409f', '#ffd500', '#f4f4f5'];

  function start() {
    const gt = window.GT_MODS?.gt;
    if (!gt) return setTimeout(start, 50);
    init(gt);
  }

  function init({ THREE, scene, renderer, handStates }) {
    const headMesh = scene.children.find(o => o.geometry?.parameters?.radius === 0.14);
    const players = new Map();   // id -> avatar
    const guests = new Map();    // host only: id -> connection
    let peer = null, hostConn = null, hosting = false, myId = '', lastSend = 0, lastTick = performance.now();
    let color = COLORS[Math.floor(Math.random() * COLORS.length)];

    // ---------- Panel ----------
    const ui = document.createElement('div');
    ui.id = 'gtmp';
    ui.innerHTML = `
      <style>
        #gtmp{position:fixed;left:14px;bottom:14px;z-index:40;width:230px;padding:12px;border-radius:14px;
          border:3px solid #3d3200;background:#ffd500;color:#3d3200;font:bold 13px system-ui,sans-serif}
        #gtmp input,#gtmp button{box-sizing:border-box;font:inherit;border:2px solid #3d3200;border-radius:8px;padding:6px;margin-top:6px}
        #gtmp input{width:100%;background:#fff;color:#222}
        #gtmp button{width:100%;background:#3d3200;color:#ffd500;cursor:pointer}
        #gtmp .sw{width:22px;height:22px;margin-right:3px;padding:0}
        #gtmp [hidden]{display:none}
        #gtmp{animation:gtmp-zoom .25s ease-out;transform-origin:bottom left}
        @keyframes gtmp-zoom{from{transform:scale(.05);opacity:0}to{transform:scale(1);opacity:1}}
      </style>
      <div>Multiplayer (P to hide)</div>
      <input data-name maxlength="12" placeholder="Your name">
      <div data-colors></div>
      <div data-lobby>
        <button data-host>Create room</button>
        <input data-code maxlength="5" placeholder="Room code">
        <button data-join>Join room</button>
      </div>
      <button data-leave hidden>Leave room</button>
      <button data-mic>Mic: off</button>
      <div data-status style="margin-top:8px">Not connected</div>
      <div data-list></div>`;
    document.body.appendChild(ui);
    const $ = k => ui.querySelector(`[data-${k}]`);
    const nameBox = $('name');
    nameBox.value = 'Monke' + Math.floor(100 + Math.random() * 900);

    // Typing here must not move your gorilla or trigger other mod keys.
    for (const type of ['keydown', 'keyup']) ui.addEventListener(type, e => e.stopPropagation());
    window.addEventListener('keydown', e => { if (e.code === 'KeyP' && !e.repeat) ui.hidden = !ui.hidden; });

    for (const c of COLORS) {
      const b = document.createElement('button');
      b.className = 'sw';
      b.style.background = c;
      b.title = 'Gorilla color';
      b.onclick = () => { color = c; };
      $('colors').appendChild(b);
    }

    const status = text => { $('status').textContent = text; };
    const roster = () => { $('list').textContent = [...players.values()].map(p => p.name).join(', '); };
    const connected = on => { $('lobby').hidden = on; $('leave').hidden = !on; };

    // ---------- Voice ----------
    // Every pair of players has its own audio call. The outgoing track always
    // exists (silent while the mic is off), so calls never need restarting.
    const calls = new Map(), ringing = new Map(), retryAt = new Map();
    let audioCtx = null, outStream = null, micStream = null, micSource = null, micBusy = false;

    function outgoing() {
      if (!outStream) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        outStream = audioCtx.createMediaStreamDestination();
      }
      audioCtx.resume();
      return outStream.stream;
    }

    const micLabel = text => { $('mic').textContent = text; };

    function micOff(label = 'Mic: off') {
      micSource?.disconnect();
      micStream?.getTracks().forEach(t => t.stop());
      micSource = micStream = null;
      micLabel(label);
    }

    async function toggleMic() {
      if (micBusy) return;
      if (micStream) return micOff();
      micBusy = true;
      micLabel('Mic: asking...');
      try {
        outgoing();
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
        micSource = audioCtx.createMediaStreamSource(micStream);
        micSource.connect(outStream);
        micLabel('Mic: ON');
      } catch {
        micOff('Mic: blocked');
      }
      micBusy = false;
    }
    $('mic').onclick = toggleMic;

    // Browsers may hold back sound until you click something (Enter VR counts).
    window.addEventListener('pointerdown', () => {
      audioCtx?.resume();
      calls.forEach(c => c.audio.play().catch(() => {}));
    }, true);

    function track(call) {
      const entry = { call, audio: new window.Audio() };
      entry.audio.autoplay = true;
      calls.set(call.peer, entry);
      call.on('stream', stream => {
        entry.audio.srcObject = stream;
        entry.audio.play().catch(() => {});
      });
      const end = () => { if (calls.get(call.peer) === entry) hangUp(call.peer); };
      call.on('close', end);
      call.on('error', end);
    }

    function hangUp(id) {
      const entry = calls.get(id);
      calls.delete(id);
      retryAt.set(id, performance.now() + 3000);
      if (!entry) return;
      entry.audio.srcObject = null;
      entry.call.close();
    }

    function voiceTick(now) {
      for (const [id, p] of players) {
        const entry = calls.get(id);
        if (entry) {
          // Proximity voice: full volume up close, quieter far away.
          const far = headMesh.position.distanceTo(p.head.position);
          entry.audio.volume = Math.max(0.1, Math.min(1, 1 - (far - 3) / 17));
        } else if (ringing.has(id)) {
          const call = ringing.get(id);
          ringing.delete(id);
          track(call);
          call.answer(outgoing());
        } else if (myId > id && now > (retryAt.get(id) || 0)) {   // one side of each pair calls
          track(peer.call(id, outgoing()));
        }
      }
    }

    // ---------- Avatars ----------
    function makeAvatar() {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1f });
      const ball = (r, m) => new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), m);
      const head = ball(0.15, mat);
      const face = ball(0.09, dark); face.position.set(0, -0.02, -0.09); face.scale.z = 0.6; head.add(face);
      const body = ball(0.17, mat); body.scale.y = 1.25;
      const left = ball(0.085, mat), right = ball(0.085, mat);
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
      tag.scale.set(0.6, 0.15, 1);
      group.add(head, body, left, right, tag);
      scene.add(group);
      return { group, mat, head, body, left, right, tag, canvas, tex, name: '', target: null, seen: 0 };
    }

    const nums = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

    function apply(id, d) {
      if (id === myId || !nums(d.h, 7) || !nums(d.l, 3) || !nums(d.r, 3)) return;
      let p = players.get(id);
      const fresh = !p;
      if (fresh) {
        if (players.size >= MAX_PLAYERS - 1) return;
        p = makeAvatar();
        players.set(id, p);
      }
      p.target = d;
      p.seen = performance.now();
      if (COLORS.includes(d.c)) p.mat.color.set(d.c);
      const name = String(d.n || 'Monke').slice(0, 12);
      if (name !== p.name) {
        p.name = name;
        const g = p.canvas.getContext('2d');
        g.clearRect(0, 0, 256, 64);
        g.font = 'bold 34px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 6; g.strokeStyle = '#000'; g.strokeText(name, 128, 32);
        g.fillStyle = '#fff'; g.fillText(name, 128, 32);
        p.tex.needsUpdate = true;
        roster();
      }
      if (fresh) {
        p.head.position.fromArray(d.h);
        p.left.position.fromArray(d.l);
        p.right.position.fromArray(d.r);
      }
    }

    function remove(id) {
      const p = players.get(id);
      if (!p) return;
      scene.remove(p.group);
      p.group.traverse(o => { if (o.isMesh) o.geometry.dispose(); o.material?.dispose(); });
      p.tex.dispose();
      players.delete(id);
      hangUp(id);
      ringing.delete(id);
      roster();
    }

    // ---------- Networking (the room creator relays everyone) ----------
    const send = (conn, msg) => { if (conn?.open) conn.send(msg); };
    const broadcast = (msg, except) => guests.forEach((c, id) => { if (id !== except) send(c, msg); });

    function drop(id) {
      const c = guests.get(id);
      guests.delete(id);
      c?.close();
      remove(id);
      broadcast({ t: 'bye', id });
    }

    function leave(message = 'Not connected') {
      const old = peer;
      peer = null; hostConn = null; hosting = false; myId = '';
      guests.forEach(c => c.close());
      guests.clear();
      old?.destroy();
      [...players.keys()].forEach(remove);
      retryAt.clear();
      ringing.clear();
      connected(false);
      status(message);
      if (message !== 'Connecting...') micOff();
    }

    function loadPeer() {
      if (window.Peer) return Promise.resolve();
      return new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = PEER_URL;
        s.onload = ok;
        s.onerror = () => { s.remove(); fail(); };
        document.head.appendChild(s);
      });
    }

    async function connect(asHost, code) {
      leave('Connecting...');
      connected(true);
      try { await loadPeer(); } catch { return leave('Could not load networking. Check your internet.'); }
      const me = asHost ? new window.Peer(PREFIX + code) : new window.Peer();
      peer = me;
      hosting = asHost;
      me.on('error', e => {
        if (peer !== me) return;
        leave(e.type === 'peer-unavailable' ? 'No room with that code.' : `Connection error: ${e.type}`);
      });
      me.on('open', id => {
        if (peer !== me) return;
        myId = id;
        if (asHost) return status(`Room code: ${code}`);
        const conn = me.connect(PREFIX + code);
        hostConn = conn;
        conn.on('open', () => status(`In room ${code}`));
        conn.on('data', m => {
          if (peer !== me || !m) return;
          if (m.t === 's') apply(m.id, m);
          else if (m.t === 'bye') remove(m.id);
          else if (m.t === 'full') leave('That room is full.');
        });
        conn.on('close', () => { if (peer === me) leave('Disconnected. The host may have left.'); });
      });
      // Calls are only answered once the caller shows up as a player in this room.
      me.on('call', call => { if (peer === me) ringing.set(call.peer, call); });
      me.on('connection', conn => {
        if (!hosting || peer !== me) return conn.close();
        conn.on('open', () => {
          if (guests.size >= MAX_PLAYERS - 1) {
            send(conn, { t: 'full' });
            return setTimeout(() => conn.close(), 500);
          }
          guests.set(conn.peer, conn);
        });
        conn.on('data', m => {
          if (!guests.has(conn.peer) || m?.t !== 's') return;
          const msg = { ...m, id: conn.peer };
          apply(conn.peer, msg);
          broadcast(msg, conn.peer);
        });
        conn.on('close', () => { if (peer === me) drop(conn.peer); });
      });
    }

    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $('host').onclick = () => {
      connect(true, Array.from({ length: 5 }, () => abc[Math.floor(Math.random() * abc.length)]).join(''));
    };
    $('join').onclick = () => {
      const code = $('code').value.trim().toUpperCase();
      if (code.length !== 5) return status('Enter the 5 character room code.');
      connect(false, code);
    };
    $('leave').onclick = () => leave();

    // ---------- VR menu (A button) ----------
    const W = 1024, H = 640, BW = 0.8, BH = 0.5;
    const art = document.createElement('canvas'); art.width = W; art.height = H;
    const artTex = new THREE.CanvasTexture(art);
    artTex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(BW, BH),
      new THREE.MeshBasicMaterial({ map: artTex, transparent: true, side: THREE.DoubleSide, depthTest: false, fog: false, toneMapped: false })
    );
    board.renderOrder = 999;
    board.visible = false;
    scene.add(board);
    let openedAt = 0, keypad = false, typed = '', buttons = [], drawn = '', aDown = false, lastPress = 0;
    const armed = { left: false, right: false };

    function layout() {
      if (keypad) {
        const keys = [...abc].map((ch, i) => ({
          label: ch, x: 16 + (i % 8) * 125, y: 170 + Math.floor(i / 8) * 115, w: 117, h: 105,
          run: () => { if (typed.length < 5) typed += ch; }
        }));
        return [...keys,
          { label: 'Back', x: 16, y: 20, w: 200, h: 100, run: () => { keypad = false; } },
          { label: 'Erase', x: 600, y: 20, w: 200, h: 100, run: () => { typed = typed.slice(0, -1); } },
          { label: 'Join', x: 808, y: 20, w: 200, h: 100, run: () => {
              if (typed.length !== 5) return;
              keypad = false;
              connect(false, typed);
            } }];
      }
      const rows = peer
        ? [['Leave room', () => leave()]]
        : [['Create room', () => $('host').onclick()], ['Join room', () => { keypad = true; typed = ''; }]];
      rows.push(
        ['Change color', () => { color = COLORS[(COLORS.indexOf(color) + 1) % COLORS.length]; }],
        ['New name', () => { nameBox.value = 'Monke' + Math.floor(100 + Math.random() * 900); }],
        [$('mic').textContent, toggleMic],
        ['Close', () => { board.visible = false; }]
      );
      return rows.map(([label, run], i) => ({
        label, run, x: i % 2 ? 522 : 22, y: 220 + Math.floor(i / 2) * 135, w: 480, h: 115
      }));
    }

    function draw() {
      const info = keypad ? typed.padEnd(5, '_').split('').join(' ') : $('status').textContent;
      const sub = keypad ? '' : `${nameBox.value}  |  Players: ${[...players.values()].map(p => p.name).join(', ') || 'just you'}`;
      const key = [keypad, info, sub, color, !!peer, $('mic').textContent].join('~');
      if (key === drawn) return;
      drawn = key;
      buttons = layout();
      const g = art.getContext('2d');
      g.clearRect(0, 0, W, H);   // keeps the area outside the corners see-through
      const round = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
      g.fillStyle = '#ffd500'; round(0, 0, W, H, 64);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#3d3200';
      g.font = 'bold 48px system-ui';
      g.fillText(info, keypad ? 408 : W / 2, keypad ? 70 : 70, keypad ? 360 : 980);
      if (!keypad) {
        g.font = 'bold 30px system-ui';
        g.fillText(sub, W / 2, 140, 980);
        g.fillStyle = color; round(432, 170, 160, 30, 15);
      }
      g.font = 'bold 44px system-ui';
      for (const b of buttons) {
        g.fillStyle = '#3d3200'; round(b.x, b.y, b.w, b.h, 28);
        g.fillStyle = '#ffd500'; g.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2, b.w - 10);
      }
      artTex.needsUpdate = true;
    }

    function openBoard() {
      const cam = renderer.xr.getCamera();
      cam.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      board.position.copy(headMesh.position).addScaledVector(fwd, 0.6);
      board.position.y -= 0.08;
      board.rotation.set(0, Math.atan2(-fwd.x, -fwd.z), 0);
      board.visible = true;
      openedAt = performance.now();
      board.scale.setScalar(0.05);
      keypad = false;
      drawn = '';
      armed.left = armed.right = false;
    }

    const local = new THREE.Vector3();
    function vrMenu(now) {
      if (!renderer.xr.isPresenting) { board.visible = false; return; }
      let a = false;
      for (const src of renderer.xr.getSession()?.inputSources ?? []) {
        if (src.handedness === 'right') a = !!src.gamepad?.buttons[4]?.pressed;
      }
      if (a && !aDown) board.visible ? (board.visible = false) : openBoard();
      aDown = a;
      if (!board.visible) return;
      draw();
      // Zoom in over a quarter second; taps count once it is full size.
      const t = Math.min(1, (now - openedAt) / 250);
      board.scale.setScalar(0.05 + 0.95 * (1 - (1 - t) ** 3));
      if (t < 1) return;
      board.updateMatrixWorld();
      for (const side of ['left', 'right']) {
        if (!handStates[side].active) continue;
        board.worldToLocal(local.copy(handStates[side].worldPos));
        if (Math.abs(local.z) > 0.11) { armed[side] = true; continue; }   // hand pulled away
        if (!armed[side] || Math.abs(local.z) > 0.06 || now - lastPress < 300) continue;
        const px = (local.x / BW + 0.5) * W, py = (0.5 - local.y / BH) * H;
        const hit = buttons.find(b => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
        if (!hit) continue;
        armed[side] = false;
        lastPress = now;
        hit.run();
        drawn = '';
        if (board.visible) draw();
      }
    }

    // ---------- Per frame ----------
    const q = new THREE.Quaternion(), target = new THREE.Vector3(), turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3();

    function mine() {
      (renderer.xr.isPresenting ? renderer.xr.getCamera() : headMesh).getWorldQuaternion(q);
      return {
        t: 's', id: myId, n: nameBox.value, c: color,
        h: [...headMesh.position.toArray(), q.x, q.y, q.z, q.w],
        l: handStates.left.worldPos.toArray(),
        r: handStates.right.worldPos.toArray()
      };
    }

    function tick() {
      const now = performance.now();
      const k = 1 - Math.exp(-(now - lastTick) / 60);  // smoothing
      lastTick = now;
      vrMenu(now);
      if (myId && headMesh && now - lastSend > 50) {   // 20 updates a second
        lastSend = now;
        if (hosting) broadcast(mine());
        else send(hostConn, mine());
      }
      if (myId && headMesh) voiceTick(now);
      for (const [id, p] of players) {
        if (now - p.seen > 10000) { hosting ? drop(id) : remove(id); continue; }
        const d = p.target;
        p.head.position.lerp(target.fromArray(d.h), k);
        p.head.quaternion.slerp(turn.fromArray(d.h, 3), k);
        p.left.position.lerp(target.fromArray(d.l), k);
        p.right.position.lerp(target.fromArray(d.r), k);
        fwd.set(0, 0, -1).applyQuaternion(p.head.quaternion);
        p.body.quaternion.setFromAxisAngle(up, Math.atan2(-fwd.x, -fwd.z));
        p.body.position.copy(p.head.position).y -= 0.26;
        p.tag.position.copy(p.head.position).y += 0.3;
      }
    }

    // Hook rendering so this works in VR and alongside other mod menus.
    const render = renderer.render.bind(renderer);
    renderer.render = (s, cam) => { if (s === scene) tick(); render(s, cam); };
  }

  start();
})();
