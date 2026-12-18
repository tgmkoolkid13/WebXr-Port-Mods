// Koolkid Client - mod menu for GorillaLocomotion-WebXR
// Desktop: M show/hide menu, F toggle fly, hold V to fly,
//          G toggle platforms, hold H to place them
// VR: left Y menu, left X next item, left trigger select,
//     right trigger fly, grips platforms
(() => {
  const start = () => {
    const M = window.GT_MODS;
    if (!M || !M.gt) return setTimeout(start, 50);
    init(M, M.gt);
  };

  function init(M, gt) {
    const { THREE, scene, renderer, handStates, playerVelocity, desktopCamera } = gt;
    const on = { fly: false, platforms: false, rainbow: false };
    const keys = new Set();
    const cycle = (key, values) => () => {
      M[key] = values[(values.indexOf(M[key]) + 1) % values.length];
    };

    const items = [
      { label: () => `Speed boost: ${M.speed}x`, run: cycle('speed', [1, 1.3, 1.7, 2.5]) },
      { label: () => `Long arms: ${M.arms}x`, run: cycle('arms', [1, 1.3, 1.6, 2]) },
      { label: () => `Gravity: ${M.gravity}x`, run: cycle('gravity', [1, 0.5, 0.2, 2]) },
      { label: () => `Fly: ${on.fly ? 'ON' : 'OFF'}`, run: () => { on.fly = !on.fly; playerVelocity.set(0, 0, 0); } },
      { label: () => `Platforms: ${on.platforms ? 'ON' : 'OFF'}`, run: () => { on.platforms = !on.platforms; } },
      { label: () => `Rainbow hands: ${on.rainbow ? 'ON' : 'OFF'}`, run: () => {
          on.rainbow = !on.rainbow;
          if (!on.rainbow) {
            handStates.left.mesh.material.color.set(0xf97316);
            handStates.right.mesh.material.color.set(0xfb923c);
          }
        } },
      { label: () => `Slow fall: ${on.slowFall ? 'ON' : 'OFF'}`, run: () => { on.slowFall = !on.slowFall; } },
      { label: () => 'Launch up', run: () => { playerVelocity.y = 7; } },
      { label: () => `Big platforms: ${on.bigPlatforms ? 'ON' : 'OFF'}`, run: () => { on.bigPlatforms = !on.bigPlatforms; } },
      { label: () => `Big hands: ${on.bigHands ? 'ON' : 'OFF'}`, run: () => { on.bigHands = !on.bigHands; setHands(); } },
      { label: () => `Hand trails: ${on.trails ? 'ON' : 'OFF'}`, run: () => { on.trails = !on.trails; } },
      { label: () => `Night mode: ${on.night ? 'ON' : 'OFF'}`, run: () => { on.night = !on.night; setNight(); } },
      { label: () => 'Dash forward', run: () => {
          const look = new THREE.Vector3();
          (renderer.xr.isPresenting ? renderer.xr.getCamera() : desktopCamera).getWorldDirection(look);
          look.y = 0;
          look.normalize();
          playerVelocity.set(look.x * 6, 2, look.z * 6);
        } },
      { label: () => `Freeze: ${on.freeze ? 'ON' : 'OFF'}`, run: () => { on.freeze = !on.freeze; } },
      { label: () => `Keep platforms: ${on.keep ? 'ON' : 'OFF'}`, run: () => { on.keep = !on.keep; } },
      { label: () => 'Clear platforms', run: () => clearPlatforms() },
      { label: () => `Ghost hands: ${on.ghost ? 'ON' : 'OFF'}`, run: () => { on.ghost = !on.ghost; setHands(); } },
      { label: () => `Snow: ${on.snow ? 'ON' : 'OFF'}`, run: () => { on.snow = !on.snow; } },
      { label: () => `Disco sky: ${on.disco ? 'ON' : 'OFF'}`, run: () => { on.disco = !on.disco; setNight(); } },
      { label: () => `Pull mod: ${['OFF', 'Low', 'Medium', 'High'][pull]}`, run: () => { pull = (pull + 1) % 4; } },
      { label: () => `Noclip: ${M.noclip ? 'ON' : 'OFF'}`, run: () => { M.noclip = !M.noclip; } },
      { label: () => `Monkey: ${FUR[fur][0]}`, run: () => { fur = (fur + 1) % FUR.length; } },
      { label: () => 'Reset all mods', run: () => {
          fur = 0;
          M.noclip = false;
          pull = 0;
          Object.assign(M, { speed: 1, arms: 1, gravity: 1 });
          Object.keys(on).forEach(k => { on[k] = false; });
          setHands();
          setNight();
          clearPlatforms();
          handStates.left.mesh.material.color.set(0xf97316);
          handStates.right.mesh.material.color.set(0xfb923c);
        } }
    ];
    let selected = 0;
    const FUR = [['Brown', 0x6b3f22], ['Gray', 0x555a60], ['Blue', 0x2f6fd6], ['OFF', null]];
    let fur = 0;
    let pull = 0;             // 0 = off, then low, medium, high
    let wasGrounded = false;

    function setHands() {
      for (const side of ['left', 'right']) {
        const mesh = handStates[side].mesh;
        mesh.scale.setScalar(on.bigHands ? 2 : 1);
        mesh.material.transparent = !!on.ghost;
        mesh.material.opacity = on.ghost ? 0.3 : 1;
        mesh.material.needsUpdate = true;
      }
    }

    // Night mode: remember the original sky, fog and light levels
    const day = { sky: scene.background, fog: scene.fog?.color.clone(), lights: [] };
    scene.traverse(o => { if (o.isLight) day.lights.push([o, o.intensity]); });
    const nightSky = new THREE.Color(0x07071a);
    function setNight() {
      scene.background = on.night ? nightSky : day.sky;
      if (scene.fog) scene.fog.color.copy(on.night ? nightSky : day.fog);
      day.lights.forEach(([light, level]) => { light.intensity = on.night ? level * 0.3 : level; });
    }

    // Hand trails: a fixed set of dots that get reused
    const dotGeo = new THREE.SphereGeometry(0.02, 8, 6);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffe600 });
    const dots = Array.from({ length: 80 }, () => {
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.visible = false;
      scene.add(dot);
      return dot;
    });
    let dotIndex = 0;

    // ---------- Menu look (rounded, classic tag-menu style) ----------
    const PER_PAGE = 4;
        const isOn = [
      () => M.speed !== 1, () => M.arms !== 1, () => M.gravity !== 1,
      () => on.fly, () => on.platforms, () => on.rainbow,
      () => on.slowFall, () => false, () => on.bigPlatforms, () => on.bigHands,
      () => on.trails, () => on.night,
      () => false, () => on.freeze, () => on.keep, () => false,
      () => on.ghost, () => on.snow, () => on.disco, () => pull > 0, () => !!M.noclip, () => fur !== 3, () => false
    ];

    // Categories list mods by their position in `items`
    const categories = [
      { name: 'Movement', mods: [0, 1, 2, 3, 20, 19, 6, 7, 12, 13] },
      { name: 'Platforms', mods: [4, 8, 14, 15] },
      { name: 'Fun', mods: [21, 5, 9, 10, 11, 16, 17, 18] },
      { name: 'Soundboard', sounds: ['Air horn', 'Laser', 'Coin', 'Bonk', 'Boing', 'Siren', 'Fart'] },
      { name: 'Credits', lines: ['Made by Koolkid', 'Helped by Claude'] }
    ];
    let category = null; // null = home screen

    const open = next => { category = next; selected = 0; refresh(); if (next) bubble(); };
    const mod = i => ({ label: items[i].label, active: isOn[i], run: () => { items[i].run(); refresh(); } });
    const view = () => category
      ? [{ label: () => '< Back', active: () => false, run: () => open(null) }, ...(category.mods || []).map(mod),
         ...(category.sounds || []).map(name => ({ label: () => name, active: () => false, run: () => playSound(name) })),
         ...(category.lines || []).map(text => ({ label: () => text, active: () => false, run: () => {} }))]
      : [
          ...categories.map(c => ({ label: () => `${c.name} >`, active: () => false, run: () => open(c) })),
          mod(items.length - 1) // Reset all mods
        ];
    const pageCount = () => Math.ceil(view().length / PER_PAGE);

    const flip = step => {
      const page = (Math.floor(selected / PER_PAGE) + step + pageCount()) % pageCount();
      selected = page * PER_PAGE;
      refresh();
    };

    // ---------- Desktop panel ----------
    const style = document.createElement('style');
    style.textContent = `
      #gtm { position:fixed; top:14px; right:14px; z-index:20; width:250px; padding:14px;
        border-radius:24px; border:4px solid #222222; color:#fff; text-align:center;
        background:linear-gradient(135deg,#ff8a8a,#ffc266,#fff27a,#8dff8d,#7ae7ff,#b9a0ff,#ff8ad8,#ff8a8a); background-size:300% 300%; animation:gtm-rainbow 4s linear infinite;
        box-shadow:0 10px 30px rgba(0,0,0,.45);
        font-family:'Arial Black',system-ui,sans-serif; }
      @keyframes gtm-rainbow { from { background-position:0% 0%; } to { background-position:150% 150%; } }
      #gtm[hidden] { display:none; }
      #gtm h3 { margin:0 0 10px; font-size:18px; color:#222222; }
      #gtm button { display:block; width:100%; margin-top:7px; padding:10px; cursor:pointer;
        border:2px solid #222222; border-radius:14px; background:#333333; color:#fff;
        font:bold 13px 'Arial Black',system-ui,sans-serif; }
      #gtm button:hover { filter:brightness(1.3); }
      #gtm button.on { background:#22a53a; }
      #gtm .nav { display:flex; gap:8px; align-items:center; }
      #gtm .nav button { width:70px; }
      #gtm small { flex:1; color:#222222; }`;
    document.head.appendChild(style);

    const panel = document.createElement('div');
    panel.id = 'gtm';
    panel.innerHTML = '<h3>KOOLKID CLIENT</h3>';
    const addButton = (parent, text, run) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.onclick = () => { run(); b.blur(); };
      parent.appendChild(b);
      return b;
    };
    const list = panel.appendChild(document.createElement('div'));
    const nav = document.createElement('div');
    nav.className = 'nav';
    addButton(nav, '<<', () => flip(-1));
    const pageText = nav.appendChild(document.createElement('small'));
    addButton(nav, '>>', () => flip(1));
    panel.appendChild(nav);
    document.body.appendChild(panel);

    // ---------- VR panel ----------
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(0.30, 0.316),
      new THREE.MeshBasicMaterial({ map: texture, depthTest: false, transparent: true })
    );
    board.renderOrder = 999;
    board.visible = false;

    // Attach the board to the left controller so it moves and turns with it
    const rig = scene.children.find(o => o.isGroup && o.children.some(c => c.isCamera));
    // Face out of the left palm, with the top of the menu toward the thumb
    board.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)
    ));
    board.position.set(0.07, 0, -0.03);
    // Small circle on the right hand, used to tap the buttons
    const pointer = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe600, depthTest: false, transparent: true })
    );
    pointer.renderOrder = 1000;
    pointer.position.set(0, 0, -0.12);
    pointer.visible = false;

    let leftGrip = null;
    for (const i of [0, 1]) {
      const grip = renderer.xr.getControllerGrip(i);
      rig.add(grip);
      grip.addEventListener('connected', e => {
        if (e.data.handedness === 'left') { leftGrip = grip; grip.add(board); }
        if (e.data.handedness === 'right') grip.add(pointer);
      });
    }

    function box(x, y, w, h, r, fill, edge) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = edge;
      ctx.stroke();
    }

    function refresh() {
      const page = Math.floor(selected / PER_PAGE);
      const shown = view().slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      const title = category ? category.name.toUpperCase() : 'KOOLKID CLIENT';
      panel.querySelector('h3').textContent = title;
      list.replaceChildren();
      shown.forEach(entry => {
        addButton(list, entry.label(), entry.run).classList.toggle('on', entry.active());
      });
      pageText.textContent = `${page + 1} / ${pageCount()}`;

      drawBoard();
    }

    function drawBoard() {
      const page = Math.floor(selected / PER_PAGE);
      const shown = view().slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      const title = category ? category.name.toUpperCase() : 'KOOLKID CLIENT';
      const shift = performance.now() / 15;
      ctx.clearRect(0, 0, 512, 540);
      const grad = ctx.createLinearGradient(0, 0, 512, 540);
      for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, `hsl(${(shift + i * 60) % 360}, 100%, 72%)`);
      box(6, 6, 500, 528, 56, grad, '#222222');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#222222';
      ctx.font = '900 44px Arial Black, sans-serif';
      ctx.fillText(title, 256, 60);
      ctx.font = 'bold 30px Arial, sans-serif';
      shown.forEach((entry, row) => {
        const i = page * PER_PAGE + row;
        const y = 108 + row * 92;
        box(36, y, 440, 76, 30, entry.active() ? '#22a53a' : '#333333', i === selected ? '#fff' : '#222222');
        ctx.fillStyle = '#fff';
        ctx.fillText(entry.label(), 256, y + 39);
      });
      box(36, 470, 110, 52, 22, '#333333', '#222222');
      box(366, 470, 110, 52, 22, '#333333', '#222222');
      ctx.fillStyle = '#fff';
      ctx.fillText('<<', 91, 497);
      ctx.fillText('>>', 421, 497);
      ctx.fillStyle = '#222222';
      ctx.fillText(`Page ${page + 1} / ${pageCount()}`, 256, 497);
      texture.needsUpdate = true;
    }
    refresh();

    // ---------- Bubble sound ----------
    let audio;
    function unlockAudio() {
      audio = audio || new AudioContext();
      if (audio.state === 'suspended') audio.resume();
    }
    // Browsers only allow sound after a click or key press (Enter VR counts)
    window.addEventListener('pointerdown', unlockAudio, true);
    window.addEventListener('keydown', unlockAudio, true);

    function bubble() {
      unlockAudio();
      // Three quick rising "bloops"
      [[0, 280], [0.07, 380], [0.13, 520]].forEach(([delay, pitch]) => {
        const t = audio.currentTime + delay;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.frequency.setValueAtTime(pitch, t);
        osc.frequency.exponentialRampToValueAtTime(pitch * 2.6, t + 0.09);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
        osc.connect(gain).connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.11);
      });
    }

    // ---------- Open and close (closing makes the menu fall) ----------
    let menuOpen = false;   // VR menu
    let falling = 0;        // seconds the VR menu has been falling
    let fallSpeed = 0;
    let desktopOpen = true;
    let drop = null;

    const home = { position: board.position.clone(), quaternion: board.quaternion.clone() };

    function openBoard() {
      menuOpen = true;
      falling = 0;
      if (leftGrip) leftGrip.add(board);
      board.position.copy(home.position);
      board.quaternion.copy(home.quaternion);
      board.visible = true;
      bubble();
    }

    function closeBoard() {
      menuOpen = false;
      falling = 0.001;
      fallSpeed = 0;
      scene.attach(board); // let go of the hand, stay where it is
    }

    function updateFall(dt) {
      if (!falling) return;
      falling += dt;
      fallSpeed += 6 * dt;
      board.position.y -= fallSpeed * dt;
      board.rotateX(-2.5 * dt);
      board.rotateZ(1.5 * dt);
      if (falling > 1) { falling = 0; board.visible = false; }
    }

    function toggleDesktop() {
      desktopOpen = !desktopOpen;
      drop?.cancel();
      if (desktopOpen) {
        panel.hidden = false;
        bubble();
        return;
      }
      drop = panel.animate(
        [{ transform: 'none', opacity: 1 },
         { transform: `translateY(${window.innerHeight}px) rotate(25deg)`, opacity: 0.6 }],
        { duration: 700, easing: 'cubic-bezier(.5,0,1,.6)', fill: 'forwards' }
      );
      drop.onfinish = () => { panel.hidden = true; };
    }

    // ---------- Soundboard ----------
    // One tone that slides from one pitch to another
    function tone(wave, from, to, length, delay = 0, volume = 0.2) {
      const t = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(from, t);
      osc.frequency.exponentialRampToValueAtTime(to, t + length);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
      gain.gain.setValueAtTime(volume, t + length * 0.8);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + length + 0.02);
    }

    function playSound(name) {
      unlockAudio();
      const sounds = {
        'Air horn': () => [0, 0.25, 0.5].forEach((d, i) =>
          [440, 554].forEach(f => tone('sawtooth', f, f, i === 2 ? 0.6 : 0.18, d, 0.1))),
        'Laser': () => tone('square', 1500, 120, 0.3, 0, 0.1),
        'Coin': () => { tone('square', 988, 988, 0.08, 0, 0.1); tone('square', 1319, 1319, 0.35, 0.08, 0.1); },
        'Bonk': () => tone('triangle', 320, 60, 0.2, 0, 0.4),
        'Boing': () => [0, 0.12, 0.24].forEach((d, i) => tone('sine', 160 + i * 30, 520 - i * 80, 0.12, d, 0.3)),
        'Siren': () => [0, 1, 2, 3].forEach(i =>
          tone('sine', i % 2 ? 900 : 500, i % 2 ? 500 : 900, 0.35, i * 0.35)),
        'Fart': () => [0, 1, 2, 3, 4, 5].forEach(i => tone('sawtooth', 110 - i * 9, 60, 0.08, i * 0.07, 0.25))
      };
      sounds[name]?.();
    }

    // ---------- Notifications ----------
    const stack = document.createElement('div');
    stack.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:30;pointer-events:none;text-align:right';
    document.body.appendChild(stack);

    const noteCanvas = document.createElement('canvas');
    noteCanvas.width = 512;
    noteCanvas.height = 96;
    const noteCtx = noteCanvas.getContext('2d');
    const noteTexture = new THREE.CanvasTexture(noteCanvas);
    noteTexture.colorSpace = THREE.SRGBColorSpace;
    const note = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.06),
      new THREE.MeshBasicMaterial({ map: noteTexture, depthTest: false, transparent: true })
    );
    note.renderOrder = 1001;
    note.visible = false;
    note.position.set(0, -0.16, -0.6); // just below the center of your view
    rig.children.find(o => o.isCamera).add(note);
    let noteTimer;

    function notify(text) {
      // Desktop popup
      const toast = document.createElement('div');
      toast.textContent = text;
      toast.style.cssText = 'display:inline-block;margin-top:8px;padding:10px 16px;border-radius:14px;border:3px solid #222222;background:linear-gradient(135deg,#ff8a8a,#ffc266,#fff27a,#8dff8d,#7ae7ff,#b9a0ff,#ff8ad8,#ff8a8a);background-size:300% 300%;animation:gtm-rainbow 4s linear infinite;color:#222;font:bold 14px system-ui,sans-serif';
      const row = document.createElement('div');
      row.appendChild(toast);
      stack.appendChild(row);
      setTimeout(() => row.remove(), 2000);

      // VR popup (shows the newest one)
      noteCtx.clearRect(0, 0, 512, 96);
      noteCtx.beginPath();
      noteCtx.roundRect(4, 4, 504, 88, 30);
      const noteGrad = noteCtx.createLinearGradient(0, 0, 512, 0);
      for (let i = 0; i <= 6; i++) noteGrad.addColorStop(i / 6, `hsl(${i * 60}, 100%, 72%)`);
      noteCtx.fillStyle = noteGrad;
      noteCtx.fill();
      noteCtx.lineWidth = 6;
      noteCtx.strokeStyle = '#222222';
      noteCtx.stroke();
      noteCtx.fillStyle = '#222222';
      noteCtx.font = 'bold 38px Arial, sans-serif';
      noteCtx.textAlign = 'center';
      noteCtx.textBaseline = 'middle';
      noteCtx.fillText(text, 256, 50, 470);
      noteTexture.needsUpdate = true;
      note.visible = renderer.xr.isPresenting;
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => { note.visible = false; }, 2000);
    }

    // Show a notification whenever a mod is used
    items.forEach((item, i) => {
      const run = item.run;
      item.run = () => {
        run();
        notify(i === items.length - 1 ? 'All mods reset' : i === 7 ? 'Launched!' : item.label());
      };
    });
    notify('Koolkid Client loaded');

    // ---------- Input ----------
    window.addEventListener('keydown', e => {
      keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'KeyM' && !renderer.xr.isPresenting) toggleDesktop();
      if (e.code === 'KeyF') { items[3].run(); refresh(); }
      if (e.code === 'KeyG') { items[4].run(); refresh(); }
    });
    window.addEventListener('keyup', e => keys.delete(e.code));
    window.addEventListener('blur', () => keys.clear());

    const held = {};
    const tapped = (name, down) => {
      const hit = down && !held[name];
      held[name] = down;
      return hit;
    };

    // ---------- Tapping with the circle ----------
    const tip = new THREE.Vector3();
    let touching = false;
    let lastTap = 0;

    function checkTap() {
      pointer.getWorldPosition(tip);
      board.updateWorldMatrix(true, false);
      board.worldToLocal(tip);
      const { width, height } = board.geometry.parameters;
      const x = (tip.x / width + 0.5) * canvas.width;
      const y = (0.5 - tip.y / height) * canvas.height;
      const inside = x >= 0 && x <= canvas.width && y >= 0 && y <= canvas.height;

      // Must pull the circle back out before it can tap again
      if (!inside || Math.abs(tip.z) > 0.03) touching = false;
      if (!inside || Math.abs(tip.z) > 0.012 || touching) return;
      touching = true;
      const now = performance.now();
      if (now - lastTap < 250) return;

      const page = Math.floor(selected / PER_PAGE);
      const row = Math.floor((y - 108) / 92);
      const i = page * PER_PAGE + row;
      if (x >= 36 && x <= 476 && row >= 0 && row < PER_PAGE && (y - 108) % 92 <= 76 && view()[i]) {
        selected = i;
        view()[i].run();
      } else if (y >= 470 && x >= 36 && x <= 146) {
        flip(-1);
      } else if (y >= 470 && x >= 366 && x <= 476) {
        flip(1);
      } else {
        return;
      }
      lastTap = now;
      const pad = [...renderer.xr.getSession().inputSources].find(src => src.handedness === 'right')?.gamepad;
      pad?.hapticActuators?.[0]?.pulse(0.6, 40)?.catch(() => {});
    }

    // ---------- Platforms ----------
    const platforms = {};
    const platformGeo = new THREE.BoxGeometry(0.36, 0.04, 0.36);
    const platformMat = new THREE.MeshStandardMaterial({ color: 0xffe600 });

    const kept = [];
    function removePlatform(p) {
      scene.remove(p.mesh);
      M.colliders.splice(M.colliders.indexOf(p.box), 1);
    }
    function clearPlatforms() {
      kept.splice(0).forEach(removePlatform);
      for (const side of Object.keys(platforms)) {
        removePlatform(platforms[side]);
        delete platforms[side];
      }
    }

    function setPlatform(side, want) {
      const current = platforms[side];
      if (want && !current && handStates[side].active) {
        const hand = handStates[side].worldPos;
        const top = Math.max(0.01, hand.y - 0.09);
        const mesh = new THREE.Mesh(platformGeo, platformMat);
        const size = on.bigPlatforms ? 2.5 : 1;
        const half = 0.18 * size;
        mesh.scale.set(size, 1, size);
        mesh.position.set(hand.x, top - 0.02, hand.z);
        scene.add(mesh);
        const box = {
          min: new THREE.Vector3(hand.x - half, top - 0.04, hand.z - half),
          max: new THREE.Vector3(hand.x + half, top, hand.z + half),
          slipPercentage: 0.001
        };
        M.colliders.push(box);
        platforms[side] = { mesh, box };
      } else if (!want && current) {
        if (on.keep) {
          kept.push(current);
          if (kept.length > 30) removePlatform(kept.shift());
        } else {
          removePlatform(current);
        }
        delete platforms[side];
      }
    }

    // ---------- Monkey player model ----------
    const headBall = scene.children.find(o => o.geometry?.type === 'SphereGeometry' && o.material?.color?.getHex() === 0x3b82f6);
    const R = headBall ? headBall.geometry.parameters.radius : 0.15;
    const furMat = new THREE.MeshStandardMaterial({ color: FUR[0][1], roughness: 0.9 });
    const monkey = new THREE.Group();
    scene.add(monkey);

    const part = (geo, material, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      monkey.add(mesh);
      return mesh;
    };
    const ball = new THREE.SphereGeometry(1, 24, 18);
    part(ball, furMat, 0, 0, 0, R, R * 1.05, R);                  // head
    part(ball, furMat, -R, R * 0.35, 0, R * 0.3, R * 0.3, R * 0.15);  // ears
    part(ball, furMat, R, R * 0.35, 0, R * 0.3, R * 0.3, R * 0.15);
    const chest = part(ball, furMat, 0, -0.34, 0.07, 0.21, 0.2, 0.15);          // chest
    const hips = part(ball, furMat, 0, -0.50, 0.09, 0.14, 0.13, 0.11);         // hips

    // The face is flat and one-sided, so it never blocks your own view
    const flat = new THREE.CircleGeometry(1, 24);
    flat.rotateY(Math.PI); // face forward (-Z)
    const skin = new THREE.MeshBasicMaterial({ color: 0xc99a72 });
    const dark = new THREE.MeshBasicMaterial({ color: 0x140c08 });
    part(flat, skin, 0, -R * 0.12, -R * 1.01, R * 0.68, R * 0.62, 1);
    for (const x of [-1, 1]) {
      part(flat, dark, x * R * 0.26, R * 0.08, -R * 1.03, R * 0.1, R * 0.14, 1);
      part(flat, dark, x * R * 0.11, -R * 0.26, -R * 1.03, R * 0.05, R * 0.05, 1);
    }

    // Group the head, ears and face so they can tilt together
    const neck = new THREE.Group();
    neck.add(...monkey.children.filter(o => o !== chest && o !== hips));
    monkey.add(neck);

    // Arms stretch from the shoulders to your hands
    const armGeo = new THREE.CylinderGeometry(0.045, 0.06, 1, 12);
    const arms = ['left', 'right'].map(side => {
      const mesh = new THREE.Mesh(armGeo, furMat);
      mesh.castShadow = true;
      scene.add(mesh);
      return { side, mesh };
    });

    const up = new THREE.Vector3(0, 1, 0);
    const look = new THREE.Vector3();
    const shoulder = new THREE.Vector3();
    const reach = new THREE.Vector3();

    function updateMonkey() {
      const show = fur !== 3 && !!headBall;
      monkey.visible = show;
      if (headBall) headBall.visible = !show;
      arms.forEach(arm => { arm.mesh.visible = show && handStates[arm.side].active; });
      if (!show) return;

      furMat.color.setHex(FUR[fur][1]);
      monkey.position.copy(headBall.position);
      (renderer.xr.isPresenting ? renderer.xr.getCamera() : desktopCamera).getWorldDirection(look);
      monkey.rotation.set(0, Math.atan2(-look.x, -look.z), 0);        // body turns
      neck.rotation.x = Math.asin(THREE.MathUtils.clamp(look.y, -1, 1)); // head nods
      monkey.updateMatrixWorld(true);

      for (const { side, mesh } of arms) {
        const hand = handStates[side];
        if (!on.rainbow) hand.mesh.material.color.setHex(FUR[fur][1]);
        shoulder.set(side === 'left' ? -0.18 : 0.18, -0.27, 0.06).applyMatrix4(monkey.matrixWorld);
        reach.copy(hand.mesh.position).sub(shoulder);
        const length = Math.max(reach.length(), 0.01);
        mesh.position.copy(shoulder).addScaledVector(reach, 0.5);
        mesh.quaternion.setFromUnitVectors(up, reach.divideScalar(length));
        mesh.scale.set(1, length, 1);
      }
    }

    // Update the model just before each frame is drawn
    let restored = true;
    const draw = renderer.render.bind(renderer);
    renderer.render = (what, camera) => {
      if (what === scene && (camera === desktopCamera || renderer.xr.isPresenting)) {
        updateMonkey();
        if (fur === 3 && !restored && !on.rainbow) {
          handStates.left.mesh.material.color.set(0xf97316);
          handStates.right.mesh.material.color.set(0xfb923c);
        }
        restored = fur === 3;
      }
      draw(what, camera);
    };

    // ---------- Rainbow mirror outline ----------
    const stripes = document.createElement('canvas');
    stripes.width = stripes.height = 256;
    const sctx = stripes.getContext('2d');
    const sweep = sctx.createLinearGradient(0, 0, 256, 256);
    for (let i = 0; i <= 6; i++) sweep.addColorStop(i / 6, `hsl(${i * 60}, 100%, 55%)`);
    sctx.fillStyle = sweep;
    sctx.fillRect(0, 0, 256, 256);
    const mirrorRainbow = new THREE.CanvasTexture(stripes);
    mirrorRainbow.colorSpace = THREE.SRGBColorSpace;
    mirrorRainbow.wrapS = mirrorRainbow.wrapT = THREE.RepeatWrapping;

    // The frame and top trim are picked out by their original colors
    scene.traverse(o => {
      const hex = o.material?.color?.getHex();
      if (hex !== 0x334155 && hex !== 0x64748b) return;
      o.material.color.set(0x000000);
      o.material.emissive.set(0xffffff);
      o.material.emissiveMap = mirrorRainbow;
      o.material.needsUpdate = true;
    });

    // ---------- Snow ----------
    const flakes = new Float32Array(600 * 3);
    for (let i = 0; i < flakes.length; i += 3) {
      flakes[i] = Math.random() * 12 - 6;
      flakes[i + 1] = Math.random() * 6;
      flakes[i + 2] = Math.random() * 12 - 6;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(flakes, 3));
    const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.04 }));
    snow.frustumCulled = false;
    snow.visible = false;
    scene.add(snow);
    const eye = new THREE.Vector3();

    function updateSnow(dt) {
      snow.visible = !!on.snow;
      if (!on.snow) return;
      (renderer.xr.isPresenting ? renderer.xr.getCamera() : desktopCamera).getWorldPosition(eye);
      snow.position.set(eye.x, eye.y - 2, eye.z); // the snow follows you
      for (let i = 1; i < flakes.length; i += 3) {
        flakes[i] -= 0.8 * dt;
        if (flakes[i] < 0) flakes[i] += 6;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }

    // ---------- Per frame (runs before physics) ----------
    const dir = new THREE.Vector3();
    let wasFlying = false;
    let lastDraw = 0;

    M.frame = dt => {
      const inVR = renderer.xr.isPresenting;
      const pads = {};
      if (inVR) {
        for (const s of renderer.xr.getSession().inputSources) {
          if (s.gamepad) pads[s.handedness] = s.gamepad;
        }
      }
      const pressed = (side, i) => !!pads[side]?.buttons[i]?.pressed;

      if (tapped('menu', pressed('left', 5))) (menuOpen ? closeBoard : openBoard)();
      const next = tapped('next', pressed('left', 4));
      const pick = tapped('pick', pressed('left', 0));
      if (!inVR) { board.visible = false; menuOpen = false; falling = 0; }
      if (inVR) panel.hidden = true;
      updateFall(dt);
      pointer.visible = inVR && menuOpen;
      if (menuOpen) {
        checkTap();
        if (next) { selected = (selected + 1) % view().length; refresh(); }
        if (pick) view()[selected].run();
      }

      // Pull mod: extra forward speed the moment your hands leave the ground
      const grounded = handStates.left.grounded || handStates.right.grounded;
      if (pull && wasGrounded && !grounded && Math.hypot(playerVelocity.x, playerVelocity.z) > 0.6) {
        const boost = [1, 1.2, 1.4, 1.7][pull];
        playerVelocity.x *= boost;
        playerVelocity.z *= boost;
      }
      wasGrounded = grounded;

      // Fly: toward where you look
      const flying = on.fly && (inVR ? pressed('right', 0) : keys.has('KeyV'));
      if (flying) {
        (inVR ? renderer.xr.getCamera() : desktopCamera).getWorldDirection(dir);
        playerVelocity.copy(dir).multiplyScalar(3.5 * M.speed);
      } else if (wasFlying) {
        playerVelocity.multiplyScalar(0.4);
      }
      wasFlying = flying;

      for (const side of ['left', 'right']) {
        const want = on.platforms && (inVR ? pressed(side, 1) : keys.has('KeyH'));
        setPlatform(side, want);
      }

      if (on.slowFall) playerVelocity.y = Math.max(playerVelocity.y, -1);

      for (const side of ['left', 'right']) {
        if (!on.trails || !handStates[side].active) continue;
        const dot = dots[dotIndex];
        dotIndex = (dotIndex + 1) % dots.length;
        dot.position.copy(handStates[side].worldPos);
        dot.visible = true;
      }
      if (!on.trails) dots.forEach(dot => { dot.visible = false; });

      if (on.freeze && !flying) playerVelocity.set(0, 0, 0);
      updateSnow(dt);
      if (on.disco) {
        const sky = new THREE.Color().setHSL((performance.now() / 5000) % 1, 0.7, 0.45);
        scene.background = sky;
        scene.fog?.color.copy(sky);
      }

      mirrorRainbow.offset.x = (performance.now() / 4000) % 1; // colors flow around the mirror

      // Rainbow theme for the menu, circle, platforms and trails
      const themeHue = (performance.now() / 4000) % 1;
      for (const material of [pointer.material, platformMat, dotMat]) material.color.setHSL(themeHue, 1, 0.55);
      if (board.visible && performance.now() - lastDraw > 100) {
        lastDraw = performance.now();
        drawBoard();
      }

      if (on.rainbow) {
        const hue = (performance.now() / 3000) % 1;
        handStates.left.mesh.material.color.setHSL(hue, 0.9, 0.55);
        handStates.right.mesh.material.color.setHSL((hue + 0.5) % 1, 0.9, 0.55);
      }
    };

    renderer.xr.addEventListener('sessionend', () => { panel.hidden = !desktopOpen; });
  }

  start();
})();
