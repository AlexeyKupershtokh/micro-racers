"use strict";
/* =====================================================================
   MICRO RACERS — DOM HUD: статы, лента событий, оружие, центр. текст,
   таблица итогов круга (1-е место — время, остальные — дельта в сек).
   ===================================================================== */
const HUD = {
  el(id) { return document.getElementById(id); },
  stats: null, feed: null, weapon: null, center: null, mute: null, lap: null,
  mapMenu: null, mapCards: [], mapBuilt: false, diffBtns: [],
  lastStats: '', lastWeapon: '', lastFeedLen: -1, lastCenter: null,
  init() {
    if (this.stats) return;
    this.stats = this.el('stats'); this.feed = this.el('feed');
    this.weapon = this.el('weaponbox'); this.center = this.el('center');
    this.mute = this.el('mute'); this.lap = this.el('laptable');
    this.mapMenu = this.el('mapmenu');
  },
  /* экран выбора карты: одна карточка на трассу (клик — выбрать,
     клик по уже выбранной — сразу старт) */
  buildMapMenu() {
    if (this.mapBuilt) return;
    this.mapBuilt = true;
    const box = this.el('mm-cards');
    TRACKS.forEach((t, i) => {
      const card = document.createElement('div');
      card.className = 'mm-card';
      card.innerHTML = '<div class="mm-key">' + (i + 1) + '</div>' +
        '<div class="mm-icon">' + t.icon + '</div>' +
        '<div class="mm-name">' + t.name + '</div>' +
        '<div class="mm-desc">' + t.desc + '</div>';
      card.addEventListener('click', () => {
        Snd.init();
        if (TRACK_IDX === i) startGame();
        else MR.selectTrack(i);
      });
      box.appendChild(card);
      this.mapCards.push(card);
    });
    // переключатель сложности (клик — выбрать)
    const dbox = this.el('mm-diff');
    DIFFS.forEach((d, i) => {
      const b = document.createElement('div');
      b.className = 'mm-diff';
      b.textContent = (i === 0 ? '🐢 ' : '🔥 ') + d.name;
      b.addEventListener('click', () => { Snd.init(); MR.setDifficulty(i); });
      dbox.appendChild(b);
      this.diffBtns.push(b);
    });
  },
};

function setCenter(html, dur) { MR.centerText = html; MR.centerT = dur; }
function addFeed(text) {
  MR.feed.unshift({ text, t: 4 });
  if (MR.feed.length > 5) MR.feed.pop();
}

function updateHUD() {
  HUD.init();
  // экран выбора карты: виден в меню и после финиша
  const showMap = MR.gameState === 'menu' || MR.gameState === 'over';
  HUD.buildMapMenu();
  HUD.mapMenu.style.display = showMap ? 'block' : 'none';
  if (showMap) {
    HUD.mapCards.forEach((cd, i) => cd.classList.toggle('sel', i === TRACK_IDX));
    HUD.diffBtns.forEach((b, i) => b.classList.toggle('sel', i === MR.difficulty));
  }
  const cars = MR.cars;
  if (!cars.length) return;
  const p = cars[0];
  const sorted = [...cars].sort((a, b) => b.progress - a.progress);
  const place = sorted.indexOf(p) + 1;
  const ord = ['1-е', '2-е', '3-е', '4-е'][place - 1];
  const s = '<b>' + p.name + '</b> · место: <b>' + ord + '</b><br>' +
    'Круг: <b>' + Math.min(p.laps + 1, TOTAL_LAPS) + '/' + TOTAL_LAPS + '</b>' +
    ' · сектор: <b>' + ((p.cp % ROUTES[p.route].length) + 1) + '/' + ROUTES[p.route].length + '</b>' +
    ' · S: <b>' + Math.round(Math.abs(p.vf) * 0.6) + '</b> км/ч' +
    '<br>HP: <b>' + Math.max(0, Math.round(p.hp)) + '</b> · 💀 фрагов: <b>' + p.kills + '</b>' +
    '<br>⏱ ' + MR.raceTime.toFixed(1) + 'с';
  if (s !== HUD.lastStats) { HUD.stats.innerHTML = s; HUD.lastStats = s; }
  const w = p.weapon
    ? '<div class="icon">' + WEAPONS[p.weapon].icon + '</div><b>' + WEAPONS[p.weapon].name + '</b><br>Патроны: ' + p.ammo
    : '<div class="icon">🎁</div>нет оружия<br><span style="opacity:.7">ищите бокс «?»</span>';
  if (w !== HUD.lastWeapon) { HUD.weapon.innerHTML = w; HUD.lastWeapon = w; }
  if (MR.feed.length !== HUD.lastFeedLen) {
    HUD.feed.innerHTML = MR.feed.map(f => '<div>' + f.text + '</div>').join('');
    HUD.lastFeedLen = MR.feed.length;
  }
  HUD.mute.textContent = Snd.muted ? '🔇 звук выкл (M)' : 'звук: M';
  // центр. текст: отсчёт 3-2-1, «ВПЕРЁД!», меню и т.п.
  const ct = MR.centerText || '';
  if (ct !== HUD.lastCenter) {
    HUD.lastCenter = ct;
    HUD.center.innerHTML = ct;
    HUD.center.style.display = ct ? 'block' : 'none';
  }
}

/* ---------- таблица итогов ---------- */
function showLapTable(dur) {
  MR.lapTableT = dur;
  HUD.init();
  HUD.lap.style.display = 'block';
  updateLapTable();
}
function hideLapTable() {
  MR.lapTableT = 0;
  HUD.init();
  if (HUD.lap) HUD.lap.style.display = 'none';
}
function updateLapTable() {
  HUD.init();
  if (!HUD.lap || !MR.cars.length) return;
  const order = [...MR.cars].sort((a, b) => {
    // ФИНИШИРОВАВШИЕ — по ВРЕМЕНИ финиша (у всех одинаковый progress = 3 круга,
    // поэтому сортировка по progress ставила их в произвольном порядке —
    // таблица расходилась с медалью). Нехинишировавшие — по прогрессу.
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1; if (b.finished) return 1;
    return b.progress - a.progress;
  });
  const lead = order[0];
  const leadSpd = Math.max(250, Math.hypot(lead.vx, lead.vy));
  const final = MR.lapTableT > 100;
  let html = '<div class="lt-title">' + (final ? 'ФИНИШ — ИТОГОВАЯ ТАБЛИЦА' : 'ИТОГИ КРУГА') + '</div>';
  order.forEach((c, i) => {
    let right;
    if (c.finished) right = '🏁 ' + c.finishTime.toFixed(1) + 'с';
    else if (i === 0) right = MR.raceTime.toFixed(1) + 'с';
    else right = '+' + ((lead.progress - c.progress) / leadSpd).toFixed(1) + 'с';
    html += '<div class="lt-row' + (c === MR.cars[0] ? ' me' : '') + '">' +
      '<span class="lt-pos">' + (i + 1) + '</span>' +
      '<b style="color:' + c.color + '">' + c.name + '</b>' +
      '<span>' + right + '</span></div>';
  });
  HUD.lap.innerHTML = html;
}