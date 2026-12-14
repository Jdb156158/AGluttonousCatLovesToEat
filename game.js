'use strict';

const $ = id => document.getElementById(id);
const field = $('field');
const ctx = field.getContext('2d');
const sheet = $('sheet');
const cats = [
  { name: '蜜桃', breed: '粉猫', row: 0 },
  { name: '芝麻', breed: '黑猫', row: 1 },
  { name: '蛋黄', breed: '橘猫', file: 'yolk.png' },
  { name: '摩卡', breed: '暹罗猫', file: 'mocha.png' },
  { name: '花卷', breed: '三花猫', file: 'calico.png' }
];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function read(key) {
  try { return localStorage.getItem('snack-cat-' + key); } catch { return null; }
}
function save(key, value) {
  try { localStorage.setItem('snack-cat-' + key, value); } catch { /* Private browsing. */ }
}

const images = new Map();
function image(file) {
  if (!images.has(file)) {
    const img = new Image();
    img.src = 'assets/' + file;
    images.set(file, img);
  }
  return images.get(file);
}
const items = image('snacks.svg'), cloud = image('cloud.svg');
let idle, action;
const savedCat = Number(read('cat'));
let selected = Number.isInteger(savedCat) && cats[savedCat] ? savedCat : 0;
let best = Number(read('best')) || 0;
let sound = read('sound') !== 'off';
let audio, round, width, height, itemSize, baseSize, floor, lastTime, frame;
let mode = 'home';
let pointer = null, target = null;
const pressed = new Set();

$('best').textContent = best;
$('sound').setAttribute('aria-pressed', sound);

function pop(from, to, duration = .1) {
  if (!sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  const oscillator = audio.createOscillator();
  const volume = audio.createGain();
  const t = audio.currentTime;
  oscillator.frequency.setValueAtTime(from, t);
  oscillator.frequency.exponentialRampToValueAtTime(to, t + duration);
  volume.gain.setValueAtTime(.001, t);
  volume.gain.linearRampToValueAtTime(.14, t + .008);
  volume.gain.exponentialRampToValueAtTime(.001, t + duration);
  oscillator.connect(volume).connect(audio.destination);
  oscillator.start(t);
  oscillator.stop(t + duration);
}

for (let i = 0; i < 48; i++) {
  const star = document.createElement('i');
  star.className = 'spark';
  star.style.cssText = `left:${Math.random()*99}%;top:${Math.random()*89}%;width:${i%5 ? 3+Math.random()*4 : 9+Math.random()*8}px;animation-delay:-${Math.random()*6}s`;
  $('stars').append(star);
}

function showPose(element, sprite) {
  element.style.backgroundImage = 'url("' + sprite.img.src + '")';
  element.style.backgroundPositionY = sprite.row * 100 + '%';
}

function showCat() {
  const { name, breed, file, row } = cats[selected];
  // The first pair share two sheets. Each new cat has both rows on one sheet.
  idle = { img: image(file || 'cats.png'), row: row ?? 0 };
  action = { img: image(file || 'actions.png'), row: row ?? 1 };
  showPose($('hero'), idle);
  $('name').textContent = name;
  $('hero').setAttribute('aria-label', breed + name);
  const current = idle;
  $('start').disabled = true;
  $('startLabel').textContent = '加载中…';
  Promise.all([idle.img, action.img].map(img => img.decode())).then(() => {
    if (current !== idle) return;
    $('start').disabled = false;
    $('startLabel').textContent = '开始游戏';
  }).catch(() => {
    if (current === idle) $('startLabel').textContent = '请刷新重试';
  });
}

function switchCat(direction) {
  selected = (selected + direction + cats.length) % cats.length;
  showCat();
  save('cat', selected);
  pop(370, 780);
  if (!reducedMotion) {
    $('hero').animate([
      { transform: 'translateX(' + direction * 25 + '%)', opacity: 0 },
      { transform: 'translateY(-6%)', opacity: 1, offset: .65 },
      { transform: 'none' }
    ], { duration: 260, easing: 'ease-out' });
  }
}
showCat();

function resize() {
  const oldWidth = width;
  width = $('game').clientWidth;
  height = $('game').clientHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  field.width = Math.round(width * dpr);
  field.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  baseSize = Math.min(height * .20, width * .255, 190);
  itemSize = Math.min(height * .10, width * .152, 94);
  floor = height * .86;
  if (round) {
    resetInput();
    round.x *= width / oldWidth;
    draw();
  }
}
window.addEventListener('resize', resize);
resize();

function resetInput() {
  pointer = target = null;
  pressed.clear();
}

function playingUI(playing) {
  $('home').hidden = $('record').hidden = $('help').hidden = playing;
  for (const el of [field, $('status'), $('meter'), $('pause'), $('tip')]) el.hidden = !playing;
}

function start() {
  round = {
    x: width / 2, direction: 0, step: 0, weight: 7, peak: 7, loss: 0, score: 0, lives: 3,
    time: 0, nextRow: 0, boost: 0, hit: 0, bite: 0, gas: 0, drops: [], effects: []
  };
  playingUI(true);
  hud();
  resume();
}

function resume() {
  if (sheet.open) sheet.close();
  resetInput();
  mode = 'play';
  pop(290, 620, .14);
  lastTime = performance.now();
  frame = requestAnimationFrame(loop);
}

function openSheet(type) {
  cancelAnimationFrame(frame);
  resetInput();
  mode = type;
  const [title, label] = {
    rules: ['怎么玩', '知道了'],
    paused: ['休息一下', '继续游戏'],
    over: [round?.weight >= 12 ? '吃撑啦！' : '晕头转向！', '再来一局']
  }[type];
  $('heading').textContent = title;
  $('confirm').textContent = label;
  $('rules').hidden = type !== 'rules';
  $('back').hidden = type === 'rules';
  $('result').hidden = type !== 'over';
  sheet.showModal();
  $('confirm').focus({ preventScroll: true });
}

function home() {
  sheet.close();
  round = null;
  mode = 'home';
  playingUI(false);
  $('best').textContent = best;
}

function finish(cause) {
  if (round.score > best) {
    best = round.score;
    save('best', best);
  }
  $('reason').textContent = cats[selected].name + cause;
  showPose($('finalCat'), round.lives === 0 ? action : idle);
  $('total').textContent = round.score;
  $('peak').textContent = displayWeight(round.peak) + ' kg';
  $('loss').textContent = round.loss.toFixed(1) + ' kg';
  pop(300, 55, .37);
  openSheet('over');
}

function displayWeight(kg) {
  return kg >= 12 ? '12.0' : Math.min(kg, 11.9).toFixed(1);
}

function hud() {
  $('score').textContent = round.score;
  Array.from($('lives').children).forEach((heart, i) => heart.classList.toggle('empty', i >= round.lives));
  $('lives').setAttribute('aria-label', '剩余 ' + round.lives + ' 颗心');
  const kg = displayWeight(round.weight);
  $('meter').className = round.weight >= 10.5 ? 'danger' : round.weight >= 9 ? 'warn' : '';
  $('meter').setAttribute('aria-valuenow', kg);
  $('fill').style.width = round.weight / 12 * 100 + '%';
  $('weight').textContent = kg + ' / 12 kg';
  $('tip').textContent = round.boost > 0 ? '火箭加速 · 跑动双倍减重' :
    round.weight >= 10.5 ? '快跑起来！接烤红薯减重' : '跑动减重 · 躲开红叉 · 别吃到 12 kg';
}

// Drops use fractions of the field so an orientation change preserves their paths.
function spawnRow() {
  // A center lane keeps the starting position in play at every aspect ratio.
  const lanes = clamp(2 * Math.floor(width / (itemSize * 3.3)) + 1, 5, 19);
  const difficulty = Math.min(1, round.time / 65);
  const count = Math.round(lanes * (.46 + .17 * difficulty));
  const columns = Array.from({ length: lanes }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const lane = columns.splice(Math.floor(Math.random() * columns.length), 1)[0];
    const chance = Math.random();
    const kind = chance < .26 ? 0 : chance < .42 ? 1 : chance < .59 ? 2 : chance < .70 ? 3 :
      chance < .75 ? 4 : chance < .79 ? 5 : 6 + Math.floor(Math.random() * 3);
    round.drops.push({ x: (lane + .5) / lanes, y: -.055, kind, phase: Math.random() * 6.28 });
  }
  round.nextRow = .74 - .27 * difficulty;
}

function catchDrop(kind) {
  const r = round;
  const x = r.x / width;
  const y = (floor - size()) / height;
  function effect(text, color) {
    r.effects.push({ x, y, text, color, age: 0 });
  }
  if (kind >= 6) {
    if (r.hit > 0) return;
    r.hit = 1.15;
    r.lives--;
    effect('−1 ♥', '#ff899d');
    pop(195, 48, .2);
    if (r.lives === 0) finish(['被闹钟吓了一跳。', '踩到了不该踩的东西。', '没躲开飞来的拖鞋。'][kind - 6]);
    return;
  }
  r.bite = .22;
  if (kind === 3) {
    const lost = Math.min(1.5, r.weight - 3);
    r.weight -= lost;
    r.gas = .58;
    effect(lost < .05 ? '噗！' : '噗！−' + lost.toFixed(1) + ' kg', '#9fffd5');
    pop(145, 56, .25);
  } else if (kind === 5) {
    r.boost = 4;
    effect('加速！', '#b7ffff');
    pop(110, 985, .32);
  } else {
    const points = [1, 3, 2, 0, 5][kind];
    r.score += points;
    r.weight += [.5, 1, .35, 0, .2][kind];
    if (r.weight >= 12 - 1e-8) r.weight = 12;
    r.peak = Math.max(r.peak, r.weight);
    effect('+' + points, '#ffeb6e');
    pop(430, 930);
    if (r.weight >= 12) finish('吃到了 12 kg，肚皮装不下啦。');
  }
}

function size() {
  return baseSize * (1 + (round.weight - 7) * .065);
}

function update(dt) {
  const r = round;
  let changed = r.boost > 0 && r.boost <= dt;
  r.time += dt;
  r.hit = Math.max(0, r.hit - dt);
  r.bite = Math.max(0, r.bite - dt);
  r.boost = Math.max(0, r.boost - dt);
  r.gas = Math.max(0, r.gas - dt);
  const speed = width * (width < height ? 1.5 : .9) * (r.boost ? 1.45 : 1);
  let dx = (Number(pressed.has('ArrowRight')) - Number(pressed.has('ArrowLeft'))) * speed * dt;
  if (target !== null) dx = clamp(target - r.x, -speed * dt, speed * dt);
  const edge = size() * .37;
  const x = clamp(r.x + dx, edge, width - edge);
  if (pointer === null && target !== null && x === clamp(target, edge, width - edge)) target = null;
  const distance = Math.abs(x - r.x);
  r.direction = Math.sign(x - r.x);
  r.x = x;
  if (distance > 0) {
    changed = true;
    r.step += distance / baseSize;
    const burn = Math.min(r.weight - 3, distance / width * (r.boost ? 1.1 : .55));
    r.weight -= burn;
    r.loss += burn;
  }
  r.nextRow -= dt;
  if (r.nextRow <= 0) spawnRow();
  const fallSpeed = .266 + Math.min(.18, r.time * .0028);
  for (let i = r.drops.length - 1; i >= 0; i--) {
    const d = r.drops[i];
    d.y += fallSpeed * dt;
    const aboveFeet = floor - d.y * height;
    if (aboveFeet < 0) {
      if (d.y > 1.1) r.drops.splice(i, 1);
      continue;
    }
    const hitWidth = size() * .293 + itemSize * .23;
    if (aboveFeet < size() * .83 + itemSize * .16 && aboveFeet > size() * .18 && Math.abs(d.x * width - r.x) < hitWidth) {
      r.drops.splice(i, 1);
      catchDrop(d.kind);
      changed = true;
      if (mode !== 'play') break;
    }
  }
  for (const fx of r.effects) fx.age += dt;
  r.effects = r.effects.filter(fx => fx.age < .69);
  if (changed) hud();
}

function drawDrop(d) {
  const s = itemSize;
  ctx.save();
  ctx.translate(d.x * width, d.y * height);
  ctx.rotate(Math.sin(d.phase + round.time * 3.6) * .15);
  ctx.drawImage(items, d.kind % 4 * 120, Math.floor(d.kind / 4) * 120, 120, 120, -s/2, -s/2, s, s);
  if (d.kind >= 6) {
    ctx.translate(s * .32, -s * .31);
    ctx.lineCap = 'round';
    ctx.beginPath();
    const a = s * .102;
    ctx.moveTo(-a, -a); ctx.lineTo(a, a);
    ctx.moveTo(a, -a); ctx.lineTo(-a, a);
    ctx.lineWidth = s * .16;
    ctx.strokeStyle = 'white';
    ctx.stroke();
    ctx.lineWidth = s * .09;
    ctx.strokeStyle = '#ff1343';
    ctx.stroke();
  }
  ctx.restore();
}

function drawCat() {
  const r = round;
  const s = size();
  const step = Math.floor(r.step * 1.8) % 2;
  const bounce = r.direction ? Math.abs(Math.sin(r.step * Math.PI * 1.8)) * .06 * s : 0;
  ctx.save();
  ctx.translate(r.x, floor);
  ctx.drawImage(cloud, -s * .62, -.13 * s, 1.24 * s, .335 * s);
  if (r.boost || r.gas) {
    ctx.fillStyle = r.gas ? '#fff5bdcc' : '#73ffffdc';
    for (let i = 0; i < 7; i++) {
      const p = (r.time * 2 + i / 7) % 1;
      ctx.beginPath();
      ctx.arc(-(r.direction || 1) * (.28 + .78 * p) * s, (-.23 + Math.sin(i * 8) * .13) * s, .13 * (1-p) * s, 0, 2*Math.PI);
      ctx.fill();
    }
  }
  let pose = 0, sheet = idle;
  if (r.lives === 0 || r.hit > .84) { pose = 2; sheet = action; }
  else if (r.weight >= 12) pose = 2;
  else if (r.bite) sheet = action;
  else if (r.direction) { pose = 1; sheet = step ? action : idle; }
  if (r.hit > 0 && r.hit < .84 && Math.sin(r.hit * 30) < 0) ctx.globalAlpha = .47;
  if (r.direction === 1 && pose === 1) ctx.scale(-1, 1);
  const w = sheet.img.naturalWidth / 3, h = sheet.img.naturalHeight / 2;
  ctx.drawImage(sheet.img, pose * w, sheet.row * h, w, h, -s/2, -s * .96 - bounce, s, s);
  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, width, height);
  for (const d of round.drops) drawDrop(d);
  drawCat();
  const fontSize = clamp(itemSize * .48, 20, 38);
  ctx.font = '900 ' + fontSize + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = fontSize * .21;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#36194b';
  for (const fx of round.effects) {
    const margin = ctx.measureText(fx.text).width / 2 + 6;
    const x = clamp(fx.x * width, margin, width - margin);
    const y = fx.y * height - (fx.age * 2.8 + .2) * fontSize;
    ctx.globalAlpha = Math.min(1, (.69 - fx.age) * 4);
    ctx.fillStyle = fx.color;
    ctx.strokeText(fx.text, x, y);
    ctx.fillText(fx.text, x, y);
  }
  ctx.globalAlpha = 1;
}

function loop(now) {
  update(clamp((now - lastTime) / 1000, 0, .05));
  lastTime = now;
  draw();
  if (mode === 'play') frame = requestAnimationFrame(loop);
}

$('sound').onclick = () => {
  sound = !sound;
  save('sound', sound ? 'on' : 'off');
  $('sound').setAttribute('aria-pressed', sound);
  pop(400, 700);
};
document.querySelector('.prev').onclick = () => switchCat(-1);
document.querySelector('.next').onclick = () => switchCat(1);
let swipe;
$('home').onpointerdown = e => { if (e.isPrimary) swipe = e.clientX; };
$('home').onpointerup = e => {
  if (e.isPrimary && Math.abs(e.clientX - swipe) > 44 && !e.target.closest('button')) {
    switchCat(Math.sign(swipe - e.clientX));
  }
};
$('start').onclick = start;
$('help').onclick = () => openSheet('rules');
$('pause').onclick = () => openSheet('paused');
$('confirm').onclick = () => {
  if (mode === 'rules') home();
  else if (mode === 'paused') resume();
  else start();
};
$('back').onclick = home;
sheet.oncancel = e => {
  e.preventDefault();
  if (mode === 'paused') resume();
  else home();
};
field.onpointerdown = e => {
  if (mode !== 'play' || !e.isPrimary) return;
  pointer = e.pointerId;
  field.setPointerCapture(pointer);
  target = e.clientX;
};
field.onpointermove = e => {
  if (pointer === e.pointerId) target = e.clientX;
};
field.onpointerup = e => {
  if (e.pointerId !== pointer) return;
  target = e.clientX;
  pointer = null;
};
field.onpointercancel = resetInput;
document.addEventListener('keydown', e => {
  if (sheet.open || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    if (mode === 'home' && !e.repeat) switchCat(e.key === 'ArrowLeft' ? -1 : 1);
    if (mode === 'play') {
      target = null;
      pressed.add(e.key);
    }
  } else if (e.key === 'Escape' && mode === 'play') {
    e.preventDefault();
    openSheet('paused');
  }
});
document.addEventListener('keyup', e => pressed.delete(e.key));
window.addEventListener('blur', () => { if (mode === 'play') openSheet('paused'); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play') openSheet('paused');
});
