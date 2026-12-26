(() => {
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const $ = (id) => document.getElementById(id);
const ui = {
  health: $('health-fill'), armor: $('armor-fill'), wave: $('wave-label'),
  ammo: $('ammo-label'), weapon: $('weapon-label'), objective: $('objective'),
  title: $('title-overlay'), shop: $('shop-overlay'), ending: $('end-overlay'),
  shopGrid: $('upgrade-grid'), cash: $('cash-label'), shopEyebrow: $('shop-eyebrow'),
};
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const rand = (a, b) => a + Math.random() * (b - a);
const stages = [
  { name: 'COUNTY ROAD', sky: '#243941', far: '#32444a', ground: '#333a32', glow: '#ffbd75', length: 1880, kills: 0 },
  { name: 'THE FLOODPLAIN', sky: '#202f3c', far: '#2c3b44', ground: '#293638', glow: '#9bc8ce', length: 2130, kills: 0 },
  { name: 'LAST LIGHT', sky: '#302c3d', far: '#41394a', ground: '#39333a', glow: '#f08a6e', length: 2390, kills: 0 },
];
const guns = [
  { name: 'SERVICE PISTOL', mag: 12, reserve: 60, damage: 1, rate: 260, spread: 0, pellets: 1, color: '#f5d785' },
  { name: 'PUMP SHOTGUN', mag: 6, reserve: 30, damage: 1, rate: 560, spread: 0.15, pellets: 5, color: '#ffc26f' },
  { name: 'COUNTY CARBINE', mag: 24, reserve: 96, damage: 1, rate: 115, spread: 0.035, pellets: 1, color: '#b8e8a1' },
];
let state, player, zombies, particles, pickups, keys = {}, touch = {}, camera = 0;
let last = 0, fireAt = 0, reloadAt = 0, soundOn = true, audio;

function freshRun() {
  state = { mode: 'title', night: 0, scrap: 0, kills: 0, upgrades: { damage: 0, mag: 0, armor: 0, vitality: 0 }, gun: 0, score: 0 };
  player = { x: 55, y: 150, w: 11, h: 22, vx: 0, vy: 0, hp: 100, maxHp: 100, armor: 0, maxArmor: 100, facing: 1, grounded: false, invuln: 0, ammo: 12, reserve: 60, reloading: false };
  zombies = []; particles = []; pickups = []; camera = 0; fireAt = reloadAt = 0;
  syncHUD();
}
function currentStage() { return stages[state.night] || stages[0]; }
function currentGun() { return guns[state.gun]; }
function syncHUD() {
  if (!state || !player) return;
  ui.health.style.width = `${clamp(player.hp / player.maxHp * 100, 0, 100)}%`;
  ui.armor.style.width = `${clamp(player.armor / player.maxArmor * 100, 0, 100)}%`;
  ui.wave.textContent = `NIGHT 0${Math.min(state.night + 1, 3)}`;
  ui.ammo.innerHTML = `${player.reloading ? '···' : player.ammo} <small>/ ${player.reserve}</small>`;
  ui.weapon.textContent = currentGun().name;
  ui.objective.textContent = `${currentStage().name}  ·  ${Math.max(0, Math.ceil((currentStage().length - player.x) / 10))}m TO EXTRACTION`;
}
function beginNight(night) {
  state.night = night;
  const base = 100 + (state.upgrades.vitality || 0) * 25;
  player.maxHp = base; player.hp = Math.min(base, player.hp + 35);
  player.maxArmor = 100 + (state.upgrades.armor || 0) * 25;
  player.armor = Math.min(player.maxArmor, player.armor + 28);
  player.x = 55; player.y = 150; player.vx = player.vy = 0; player.invuln = 1.2; player.reloading = false;
  player.ammo = currentGun().mag + (state.upgrades.mag || 0) * 4;
  player.reserve = currentGun().reserve + (state.upgrades.mag || 0) * 16;
  zombies = []; particles = []; pickups = []; camera = 0;
  state.kills = 0; currentStage().kills = 0; state.mode = 'playing';
  ui.title.classList.add('hidden'); ui.shop.classList.add('hidden'); ui.ending.classList.add('hidden');
  syncHUD();
}
function audioBeep(freq, duration = 0.06, type = 'square', volume = 0.025) {
  if (!soundOn) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = type; osc.frequency.value = freq; gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    osc.connect(gain); gain.connect(audio.destination); osc.start(); osc.stop(audio.currentTime + duration);
  } catch (_) { /* Audio is optional. */ }
}
function startFire() {
  if (state.mode !== 'playing' || player.reloading) return;
  const gun = currentGun();
  if (player.ammo <= 0) { reload(); return; }
  const now = performance.now();
  if (now - fireAt < gun.rate) return;
  fireAt = now; player.ammo--;
  audioBeep(state.gun === 1 ? 95 : state.gun === 2 ? 210 : 155, 0.075, 'sawtooth', 0.035);
  const damage = gun.damage + (state.upgrades.damage || 0);
  const shotY = player.y + 9;
  for (let i = 0; i < gun.pellets; i++) {
    const aim = player.facing + rand(-gun.spread, gun.spread);
    const target = zombies.filter(z => (z.x - player.x) * player.facing > 0 && Math.abs(z.y + 10 - shotY) < 25)
      .sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0];
    if (target && (gun.pellets > 1 || Math.abs(target.x - player.x) < 430)) {
      const deviation = Math.abs(aim - player.facing) * 220;
      if (deviation < (gun.pellets > 1 ? 42 : 27)) hitZombie(target, damage);
    }
  }
  for (let i = 0; i < 5; i++) particles.push({ x: player.x + player.facing * 15 - camera, y: shotY + rand(-2, 2), vx: player.facing * rand(25, 90), vy: rand(-26, 26), life: rand(.07, .2), color: gun.color });
  syncHUD();
}
function reload() {
  if (state.mode !== 'playing' || player.reloading || player.ammo >= currentGun().mag || player.reserve <= 0) return;
  player.reloading = true; reloadAt = performance.now() + (state.gun === 1 ? 1150 : 820);
  audioBeep(390, .035, 'triangle', .012);
  setTimeout(() => {
    if (state.mode !== 'playing' || !player.reloading) return;
    const needed = currentGun().mag + (state.upgrades.mag || 0) * 4 - player.ammo;
    const loaded = Math.min(needed, player.reserve);
    player.ammo += loaded; player.reserve -= loaded; player.reloading = false; syncHUD();
    audioBeep(620, .05, 'triangle', .016);
  }, state.gun === 1 ? 1150 : 820);
}
function hitZombie(z, damage) {
  if (z.dead) return;
  z.hp -= damage; z.flash = .11;
  for (let i = 0; i < 4; i++) particles.push({ x: z.x - camera, y: z.y + rand(4, 18), vx: rand(-40, 40), vy: rand(-55, 10), life: rand(.16, .38), color: '#a84d48' });
  if (z.hp <= 0) {
    z.dead = true; state.kills++; state.scrap += 6 + Math.floor(Math.random() * 5); state.score += 100;
    if (Math.random() < .17) pickups.push({ x: z.x, y: 160, kind: Math.random() < .5 ? 'health' : 'ammo' });
    audioBeep(72, .12, 'triangle', .025);
  }
}
function spawnZombie(x) {
  if (zombies.filter(z => !z.dead).length >= 7) return;
  const elite = state.night > 0 && Math.random() < .18;
  zombies.push({ x, y: 155, w: elite ? 15 : 12, h: 21, hp: elite ? 3 : 2, maxHp: elite ? 3 : 2, speed: rand(13, 21) + state.night * 2 + (elite ? 4 : 0), attack: 0, dead: false, flash: 0, phase: rand(0, 8), elite });
}
function hurtPlayer(amount) {
  if (player.invuln > 0) return;
  const absorbed = Math.min(player.armor, amount * .72);
  player.armor -= absorbed; player.hp -= amount - absorbed; player.invuln = .8;
  audioBeep(78, .16, 'sawtooth', .04); syncHUD();
  if (player.hp <= 0) finishRun(false);
}
function finishRun(won) {
  state.mode = 'end';
  $('end-eyebrow').textContent = won ? 'ALL THREE NIGHTS · CLEARED' : 'THE COUNTY CLAIMS ANOTHER';
  $('end-title').innerHTML = won ? 'You made<br><span>it out.</span>' : 'The dark<br><span>won.</span>';
  $('end-copy').textContent = won ? `Dawn breaks over the rail yard. ${state.kills} infected down · ${state.score.toLocaleString()} points earned. You are one of the lucky ones.` : `You survived until Night 0${state.night + 1} and put ${state.kills} infected down. The radio will remember your name.`;
  ui.ending.classList.remove('hidden'); audioBeep(won ? 660 : 110, .4, 'triangle', .03);
}
function clearNight() {
  state.scrap += 20 + state.night * 10;
  if (state.night >= 2) { finishRun(true); return; }
  state.mode = 'shop';
  ui.shopEyebrow.textContent = `SAFE HOUSE · NIGHT 0${state.night + 1} CLEARED`;
  ui.cash.textContent = state.scrap;
  buildShop(); ui.shop.classList.remove('hidden');
}
const upgradeDefs = [
  { key: 'shotgun', title: 'Pump shotgun', desc: 'A close-range wall of buckshot. 5 pellets per blast.', cost: 36, once: true },
  { key: 'carbine', title: 'County carbine', desc: 'Fast, steady fire with a larger magazine.', cost: 64, once: true },
  { key: 'damage', title: 'Hollow points', desc: '+1 damage per bullet. Stacks twice.', cost: 30, max: 2 },
  { key: 'mag', title: 'Ammo pouch', desc: '+4 magazine rounds & +16 reserve.', cost: 24, max: 3 },
  { key: 'armor', title: 'Reinforced plates', desc: '+25 armor capacity and restore 45 armor.', cost: 28, max: 3 },
  { key: 'vitality', title: 'Field dressing', desc: '+25 max health and restore 45 health.', cost: 28, max: 3 },
];
function buildShop() {
  ui.shopGrid.innerHTML = '';
  upgradeDefs.forEach(item => {
    const level = state.upgrades[item.key] || 0;
    const owned = (item.key === 'shotgun' && state.gun >= 1) || (item.key === 'carbine' && state.gun >= 2) || (item.max && level >= item.max);
    const locked = item.key === 'carbine' && state.gun < 1;
    const card = document.createElement('div');
    card.className = 'upgrade';
    const icon = item.key === 'shotgun' ? '▰' : item.key === 'carbine' ? '⌁' : item.key === 'damage' ? '✹' : item.key === 'mag' ? '▤' : item.key === 'armor' ? '⬡' : '✚';
    const action = document.createElement('button');
    action.disabled = owned || locked || state.scrap < item.cost;
    action.textContent = owned ? 'OWNED' : locked ? 'LOCKED' : `${item.cost} SCRAP  ·  BUY`;
    action.addEventListener('click', () => buyUpgrade(item));
    card.innerHTML = `<span class="icon">${icon}</span><h3>${item.title}${item.max ? ` <small>LV ${level}/${item.max}</small>` : ''}</h3><p>${item.desc}</p>`;
    card.appendChild(action);
    ui.shopGrid.appendChild(card);
  });
}
function buyUpgrade(item) {
  if (state.scrap < item.cost) return;
  if (item.key === 'shotgun') state.gun = 1;
  else if (item.key === 'carbine') state.gun = 2;
  else {
    state.upgrades[item.key] = (state.upgrades[item.key] || 0) + 1;
    if (item.key === 'armor') { player.maxArmor += 25; player.armor = Math.min(player.maxArmor, player.armor + 45); }
    if (item.key === 'vitality') { player.maxHp += 25; player.hp = Math.min(player.maxHp, player.hp + 45); }
  }
  state.scrap -= item.cost; ui.cash.textContent = state.scrap;
  audioBeep(720, .1, 'triangle', .03); buildShop(); syncHUD();
}

function rect(x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h)); }
function drawBackground() {
  const stage = currentStage();
  ctx.fillStyle = stage.sky; ctx.fillRect(0, 0, W, H);
  const sunX = 293 - camera * .025;
  ctx.fillStyle = stage.glow; ctx.globalAlpha = .8; ctx.fillRect(sunX, 45, 23, 23); ctx.globalAlpha = 1;
  // Layered silhouettes drift at different speeds for a little 16-bit depth.
  for (let layer = 0; layer < 3; layer++) {
    const parallax = camera * (.12 + layer * .13);
    const base = 137 + layer * 9;
    ctx.fillStyle = layer === 0 ? '#202e32' : layer === 1 ? stage.far : '#283534';
    for (let i = -1; i < 8; i++) {
      const x = Math.floor(i * 72 - (parallax % 72));
      const height = 18 + ((i * 17 + layer * 13 + state.night * 7) % 28 + 28) % 28;
      rect(x, base - height, 42 + (i % 3) * 8, height);
      if ((i + layer) % 3 === 0) {
        rect(x + 8, base - height - 13, 4, 13, '#131f22');
        rect(x + 29, base - height - 8, 3, 8, '#131f22');
      }
    }
  }
  // Broken fence, weeds, and uneven ground.
  rect(0, 177, W, 39, stage.ground);
  rect(0, 176, W, 3, '#53604b');
  for (let i = 0; i < 34; i++) {
    const x = Math.floor((i * 47 - camera * .78) % (W + 50));
    const px = x < 0 ? x + W + 50 : x;
    rect(px, 181 + (i % 3) * 7, 5 + i % 9, 2, i % 2 ? '#4b5140' : '#242e2b');
    if (i % 4 === 0) { rect(px + 5, 170, 2, 8, '#56634b'); rect(px + 2, 174, 6, 2, '#56634b'); }
  }
  // A distant utility pole every few screens.
  for (let i = 0; i < 5; i++) {
    let x = Math.floor((i * 120 - camera * .42) % (W + 120)); if (x < -10) x += W + 120;
    rect(x, 108, 2, 68, '#1a2729'); rect(x - 8, 110, 19, 2, '#1a2729');
    rect(x - 9, 114, 1, 22, '#1a2729'); rect(x + 10, 114, 1, 22, '#1a2729');
  }
  // Rain streaks in later nights.
  if (state.night > 0) {
    ctx.globalAlpha = .22; ctx.fillStyle = '#a6d2d4';
    for (let i = 0; i < 28; i++) { const x = (i * 53 + performance.now() * .018) % W; rect(x, (i * 31) % H, 1, 5); }
    ctx.globalAlpha = 1;
  }
}
function drawPlayer() {
  const x = Math.round(player.x - camera), y = Math.round(player.y);
  if (player.invuln > 0 && Math.floor(performance.now() / 75) % 2) return;
  // Shadow, boots, jacket, head, and bandana.
  ctx.fillStyle = '#10171977'; ctx.fillRect(x - 4, y + 21, 19, 3);
  rect(x + 1, y + 16, 4, 6, '#262b2b'); rect(x + 7, y + 16, 4, 6, '#262b2b');
  rect(x + 1, y + 8, 10, 9, '#6b7950'); rect(x - 1, y + 10, 3, 6, '#8d9860');
  rect(x + 2, y + 2, 8, 7, '#c99b70'); rect(x + 1, y + 1, 10, 3, '#35302a');
  rect(x + (player.facing > 0 ? 8 : 2), y + 5, 2, 1, '#171a19');
  const gunX = player.facing > 0 ? x + 10 : x - 5;
  rect(gunX, y + 10, 9, 3, state.gun === 1 ? '#75634a' : '#333d3c');
  rect(gunX + (player.facing > 0 ? 7 : 0), y + 9, 4, 2, '#a5aa92');
  if (player.reloading) { rect(x - 1, y - 4, 14, 2, '#d8e16c'); }
}
function drawZombie(z) {
  if (z.dead) return;
  const x = Math.round(z.x - camera), y = Math.round(z.y + Math.sin(z.phase) * 1.2);
  if (x < -25 || x > W + 25) return;
  const skin = z.flash > 0 ? '#e4d8b6' : z.elite ? '#9e7770' : '#87917a';
  ctx.fillStyle = '#10171977'; ctx.fillRect(x - 4, y + 18, z.w + 8, 3);
  rect(x + 2, y + 14, 4, 7, '#353b32'); rect(x + 8, y + 13, 4, 8, '#29332e');
  rect(x + 3, y + 6, z.w - 3, 10, z.elite ? '#634a45' : '#4b574b');
  rect(x + (z.x > player.x ? 1 : z.w - 1), y + 9, 5, 3, skin);
  rect(x + 4, y, 8, 8, skin); rect(x + 3, y - 2, 8, 3, '#353432');
  rect(x + 9, y + 3, 2, 2, '#df5f4e');
  if (z.elite) { rect(x + 3, y - 5, 9, 3, '#bea06f'); }
  if (z.hp < z.maxHp) {
    rect(x, y - 8, z.w + 3, 2, '#202525'); rect(x, y - 8, (z.w + 3) * z.hp / z.maxHp, 2, '#d9755e');
  }
}
function drawExit() {
  const x = currentStage().length - camera;
  if (x < -10 || x > W + 18) return;
  rect(x, 128, 2, 49, '#b4b59a'); rect(x - 8, 130, 18, 3, '#b4b59a');
  const pulse = .45 + Math.sin(performance.now() * .008) * .25;
  ctx.globalAlpha = pulse; rect(x - 5, 137, 12, 25, '#d6f36a'); ctx.globalAlpha = 1;
  rect(x - 2, 143, 6, 12, '#eff4c8');
}
function drawScene() {
  drawBackground(); drawExit();
  pickups.forEach(p => {
    const x = p.x - camera; const color = p.kind === 'health' ? '#e78272' : '#d6f36a';
    rect(x - 4, p.y - 8, 9, 9, color); rect(x - 2, p.y - 6, 5, 5, '#172024');
    rect(x - 1, p.y - 5, 3, 3, color);
  });
  zombies.forEach(drawZombie); drawPlayer();
  particles.forEach(p => rect(p.x, p.y, 2, 2, p.color));
  // Subtle vignette gives the tiny game frame an arcade-screen finish.
  ctx.fillStyle = '#07100b'; ctx.globalAlpha = .18;
  ctx.fillRect(0, 0, W, 5); ctx.fillRect(0, H - 5, W, 5); ctx.globalAlpha = 1;
}
function update(dt) {
  if (state.mode !== 'playing') return;
  const speed = 78;
  const left = keys.ArrowLeft || keys.KeyA || touch.left;
  const right = keys.ArrowRight || keys.KeyD || touch.right;
  if (left !== right) { player.vx = left ? -speed : speed; player.facing = left ? -1 : 1; }
  else player.vx *= Math.pow(.001, dt);
  player.x = clamp(player.x + player.vx * dt, 8, currentStage().length + 30);
  if ((keys.Space || keys.ArrowUp || keys.KeyW || touch.jump) && player.grounded) {
    player.vy = -152; player.grounded = false; audioBeep(240, .045, 'square', .012);
  }
  player.vy += 410 * dt; player.y += player.vy * dt;
  if (player.y + player.h >= 177) { player.y = 177 - player.h; player.vy = 0; player.grounded = true; }
  player.invuln = Math.max(0, player.invuln - dt);
  if (keys.KeyF || keys.Mouse || touch.fire) startFire();
  if (keys.KeyR) { keys.KeyR = false; reload(); }
  if (player.x > camera + 150) camera = Math.min(currentStage().length - W + 100, player.x - 150);
  camera = Math.max(0, camera);
  const live = zombies.filter(z => !z.dead);
  const farthest = live.reduce((n, z) => Math.max(n, z.x), player.x);
  if (player.x < currentStage().length - 90 && farthest < player.x + 205 && Math.random() < dt * (0.42 + state.night * .18)) spawnZombie(Math.min(currentStage().length - 20, player.x + rand(210, 340)));
  zombies.forEach(z => {
    if (z.dead) return;
    z.phase += dt * 7; z.flash = Math.max(0, z.flash - dt);
    if (Math.abs(z.x - player.x) < 19) {
      z.attack += dt;
      if (z.attack > 1.05) { z.attack = 0; hurtPlayer(8 + state.night * 2); }
    } else z.x += Math.sign(player.x - z.x) * z.speed * dt;
  });
  pickups = pickups.filter(p => {
    if (Math.abs(p.x - player.x) < 16) {
      if (p.kind === 'health') player.hp = Math.min(player.maxHp, player.hp + 24);
      else player.reserve += 18;
      audioBeep(540, .08, 'triangle', .018); syncHUD(); return false;
    }
    return true;
  });
  particles = particles.filter(p => { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 110 * dt; return p.life > 0; });
  if (player.x >= currentStage().length) clearNight();
  syncHUD();
}
function frame(now) {
  const dt = Math.min(.033, (now - last) / 1000 || 0); last = now;
  update(dt); drawScene(); requestAnimationFrame(frame);
}

// Keyboard, pointer, and touch input all feed the same tiny control state.
window.addEventListener('keydown', e => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'KeyR') reload();
  if (e.code === 'KeyF') startFire();
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
canvas.addEventListener('pointerdown', e => { if (state.mode === 'playing') { keys.Mouse = true; startFire(); } });
window.addEventListener('pointerup', () => { keys.Mouse = false; });
$('start-btn').addEventListener('click', () => { audioBeep(440); beginNight(0); });
$('continue-btn').addEventListener('click', () => beginNight(state.night + 1));
$('restart-btn').addEventListener('click', () => { freshRun(); ui.title.classList.remove('hidden'); ui.ending.classList.add('hidden'); });
$('sound-btn').addEventListener('click', e => { soundOn = !soundOn; e.currentTarget.textContent = `Sound: ${soundOn ? 'on' : 'off'}`; if (soundOn) audioBeep(440); });
document.querySelectorAll('[data-hold]').forEach(button => {
  const action = button.dataset.hold;
  button.addEventListener('pointerdown', e => { e.preventDefault(); touch[action] = true; button.setPointerCapture(e.pointerId); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => button.addEventListener(name, () => { touch[action] = false; }));
});
document.querySelectorAll('[data-tap]').forEach(button => button.addEventListener('pointerdown', e => {
  e.preventDefault(); touch[button.dataset.tap] = true; setTimeout(() => { touch[button.dataset.tap] = false; }, 180);
}));
window.addEventListener('blur', () => { keys = {}; touch = {}; });

freshRun(); requestAnimationFrame(frame);
})();
