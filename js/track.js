"use strict";
/* =====================================================================
   MICRO RACERS — ТРАССЫ. Три карты в одном движке:
   0) ГОНОЧНЫЙ СТОЛ — деревянный стол с мебелью и развилкой;
   1) ШКОЛЬНЫЙ СТОЛ — светлый стол со школьной принадлежностями;
   2) ПОЛ С ИГРУШКАМИ — ковёр среди игрушек на полу.
   Вся поверхность карты — гоночная; за краем можно УПАСТЬ (респавн у
   последнего чекпоинта). Осевая линия круга — Catmull-Rom по WP.

   Архитектура: TRACK_DEFS — «сырые» данные карт; buildTrack() строит
   производные массивы (осевые, сегменты, кумулятивы, рампы). Активные
   глобалы (WP, SMOOTH, OBST, …) — ПЕРЕЗАВПИСЫВАЕМЫЕ let-переменные:
   applyTrack(i) переключает игру на карту i (см. MR.selectTrack).
   ===================================================================== */

const WORLD = { w: 2400, h: 1600 };   // одинаков у всех карт
const TOTAL_LAPS = 3;                 // круги одинаковы на всех картах

// сглаживание Catmull-Rom с интерполяцией ширины
function buildSmooth(ctrl, sub) {
  const pts = [], n = ctrl.length;
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    for (let j = 0; j < sub; j++) {
      const t = j / sub, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      pts.push({ x, y, w: lerp(p1.w, p2.w, t) });
    }
  }
  return pts;
}

// вершинные нормали к осевой (среднее направлений соседних сегментов) —
// нужны для отрисовки ленты без щелей: соседние квады имеют ОБЩИЕ вершины
function computeNorms(sm) {
  const n = sm.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = sm[(i - 1 + n) % n], b = sm[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
    out.push({ x: -dy / L, y: dx / L });
  }
  return out;
}

/* =====================================================================
   СЫРЫЕ ДАННЫЕ КАРТ. Одинаковые требования ко всем картам:
   длина круга ~6.2–6.6 тыс. px, 8 чекпоинтов, 5 препятствий, 4 лужи,
   4–5 трамплинов, 8 боксов, стартовая решётка ЗА линией финиша.
   ===================================================================== */
const TRACK_DEFS = [
  /* ---------- 0. ГОНОЧНЫЙ СТОЛ (классика Micro Machines) ---------- */
  {
    id: 'desk', name: 'ГОНОЧНЫЙ СТОЛ', icon: '🪵',
    desc: 'Деревянный стол, кружки и книги, развилка у трамплина',
    fallMsg: '⬇ выпал со стола',
    laps: 3, world: { w: 2400, h: 1600 },
    table: { x: 120, y: 100, w: 2160, h: 1400 },
    // контрольные точки круга: x, y и «радиус зоны» w (чекпоинты/линия).
    // WP[0] — старт/финиш: СЕРЕДИНА ВЕРХНЕЙ части карты.
    wp: [
      { x: 1150, y: 260,  w: 110 },  // 0 — старт/финиш (середина верха)
      { x: 1550, y: 170,  w: 100 },
      { x: 1950, y: 230,  w: 90  },
      { x: 2180, y: 430,  w: 80  },
      { x: 2050, y: 680,  w: 70  },  // шикана
      { x: 2200, y: 900,  w: 75  },
      { x: 2000, y: 1100, w: 80  },
      { x: 2100, y: 1330, w: 90  },
      { x: 1800, y: 1450, w: 100 },
      { x: 1400, y: 1380, w: 95  },
      { x: 1100, y: 1470, w: 90  },  // вираж-серп
      { x: 750,  y: 1380, w: 100 },
      { x: 450,  y: 1450, w: 100 },
      { x: 220,  y: 1200, w: 90  },
      { x: 380,  y: 950,  w: 75  },  // шикана слева
      { x: 200,  y: 700,  w: 80  },
      { x: 280,  y: 430,  w: 100 },
      { x: 300,  y: 220,  w: 85 },   // рукава развилки сужены — островок шире
      { x: 750,  y: 180,  w: 85 },
    ],
    // РАЗВЕТВЛЕНИЕ: трасса делится на два коридора РАНЬШЕ верхнего левого
    // угла — отрезвление происходит на WP[16] (280,430), а НЕ на WP[17]:
    // иначе машина подъезжала к углу на СЕВЕР и spline разворачивал её
    // на ~150° вниз — получалась шикана. Новый коридор — плавная дуга
    // внутрь стола; у въезда и съезда ленты двух коридоров ПЕРЕКРЫВАЮТСЯ
    // (асфальт переходит в асфальт). Чекпоинтов на развилке НЕТ.
    // рукава УЗКИЕ (w 56–62) и разведены: между ними — широкий деревянный
    // «островок» (мин. зазор ~0–40 px по кромкам, в середине ~130 px)
    branchWp: [
      { x: 570,  y: 400, w: 56 },   // съезд с основной — триггер игрока
      { x: 830,  y: 540, w: 56 },
      { x: 1050, y: 430, w: 62 },   // выезд к старт/финишу
    ],
    cpIdx: [0, 3, 5, 8, 10, 13, 15, 16],   // 8 CP; последний — перед развилкой (рядом с трамплином)
    grid: [[1090, 314], [1073, 236], [1032, 327], [1015, 250]],
    obst: [
      { x: 1180, y: 760,  r: 92, kind: 'mug'  },
      { x: 640,  y: 640,  r: 64, kind: 'book' },
      { x: 1720, y: 1080, r: 74, kind: 'book' },
      { x: 1560, y: 620,  r: 58, kind: 'book' },
      { x: 950,  y: 1120, r: 66, kind: 'mug'  },
    ],
    ramps: [{ x: 700, y: 185 }, { x: 1750, y: 200 }, { x: 600, y: 1415 }, { x: 240, y: 565 },
      { x: 700, y: 470 }],   // последний — на новом коридоре развилки (на его осевой)
    water: [
      { x: 2050, y: 680,  r: 80 },
      { x: 1100, y: 1470, r: 75 },
      { x: 380,  y: 950,  r: 70 },
      { x: 890,  y: 510,  r: 55 },   // лужа на новом коридоре развилки (на его осевой)
    ],
    boxSpots: [
      { x: 750, y: 180 }, { x: 1150, y: 260 }, { x: 2180, y: 430 }, { x: 2200, y: 900 },
      { x: 2100, y: 1330 }, { x: 1400, y: 1380 }, { x: 220, y: 1200 }, { x: 200, y: 700 },
    ],
    theme: {
      surface: 'desk',
      table: { rim: 0x53351d, top: 0x9c6b3f, plank: 0x8a5a33, shine: 0xb07c4a },
      road: { edge: 0xd0392b, asphalt: 0x4a4f57 },
      floor: { base: 0x2b2622, line: 0x241f1b, a: 0x322c26, b: 0x262019 },
      water: { fill: 0x3f78c2, light: 0x6fa8e8 },
      mini: { top: 0x9c6b3f, rim: 0x53351d },
      big: [
        { tex: 'bigpencil', x: 780,  y: 520,  a: 18 },
        { tex: 'bigring',   x: 1560, y: 300,  a: 0 },
        { tex: 'bigeraser', x: 1750, y: 1250, a: -14 },
        { tex: 'bigpencil', x: 620,  y: 1250, a: 160 },
      ],
    },
  },

  /* ---------- 1. ШКОЛЬНЫЙ СТОЛ ---------- */
  {
    id: 'school', name: 'ШКОЛЬНЫЙ СТОЛ', icon: '✏️',
    desc: 'Светлый стол, карандаши, тоннель и эстакада через собственную трассу',
    fallMsg: '⬇ выпал со школьного стола',
    laps: 3, world: { w: 2400, h: 1600 },
    table: { x: 120, y: 100, w: 2160, h: 1400 },
    wp: [
      { x: 1150, y: 260,  w: 110 },  // 0 — старт/финиш (середина верха)
      { x: 1480, y: 200,  w: 100 },
      { x: 1860, y: 240,  w: 90  },
      { x: 2150, y: 440,  w: 80  },  // правая шпилька
      { x: 1930, y: 640,  w: 70  },  // шикана
      { x: 1620, y: 570,  w: 70  },
      // САМОПЕРЕСЕЧЕНИЕ «лассо»: трасса съезжает вниз, наматывает почти
      // полный круг (центр ~1340,880, r~120) и КАСАТЕЛЬНО уходит на WP8 —
      // съезд пересекает съезжающий коридор у точки (~1484,820) под ~93°.
      // Все повороты плавные (касательный выход — без шпилек).
      // Там же: ТОННЕЛЬ по съезжающему коридору и ЭСТАКАДА поверх него
      // (см. tunnel/bridge ниже).
      { x: 1460, y: 880,  w: 65  },  // восток круга
      { x: 1425, y: 965,  w: 65  },  // юго-восток
      { x: 1340, y: 1000, w: 65  },  // юг
      { x: 1255, y: 965,  w: 65  },  // юго-запад
      { x: 1220, y: 880,  w: 65  },  // запад
      { x: 1255, y: 795,  w: 65  },  // северо-запад
      { x: 1340, y: 760,  w: 65  },  // север
      { x: 1425, y: 795,  w: 65  },  // северо-восток (касательный съезд)
      { x: 1870, y: 990,  w: 80  },
      { x: 2110, y: 1170, w: 85  },
      { x: 1930, y: 1390, w: 95  },  // нижний вираж
      { x: 1560, y: 1310, w: 90  },
      { x: 1270, y: 1410, w: 90  },  // серпантин
      { x: 930,  y: 1330, w: 95  },
      { x: 590,  y: 1400, w: 100 },
      { x: 280,  y: 1230, w: 90  },
      { x: 420,  y: 1000, w: 75  },  // шикана слева
      { x: 250,  y: 760,  w: 80  },
      { x: 360,  y: 500,  w: 90  },
      { x: 700,  y: 270,  w: 120 },
    ],
    // развилки нет — замкнутый круг с самопересечением «лассо» (26 точек)
    cpIdx: [0, 3, 6, 9, 14, 16, 19, 22],
    // ТОННЕЛЬ + ЭСТАКАДА на точке самопересечения:
    //  - tunnel: тёмная труба ВДОЛЬ съезжающего коридора (ang~1.92 рад),
    //    машина внутри прячется (проезд «внутрь», см. scene.js);
    //  - bridge: эстакада ПОВЕРХ тоннеля — по касательному съезду (ang~0.40);
    //    съезд с полотна эстакады в её зоне = падение с эстакады (game.js).
    tunnel: { x: 1484, y: 820, ang: 1.92, len: 240, w: 160 },
    bridge: { x: 1484, y: 820, ang: 0.40, len: 260, w: 150 },
    grid: [[1088, 312], [1074, 234], [1024, 323], [1010, 245]],
    obst: [
      { x: 800,  y: 1000, r: 85, kind: 'pencil' },  // гигантский карандаш
      { x: 900,  y: 700,  r: 65, kind: 'ruler' },   // линейка
      { x: 1150, y: 500,  r: 60, kind: 'eraser' },  // ластик
      { x: 560,  y: 650,  r: 80, kind: 'ink' },     // чернильница
      { x: 980,  y: 900,  r: 65, kind: 'eraser' },
    ],
    ramps: [{ x: 1480, y: 200 }, { x: 2110, y: 1170 }, { x: 590, y: 1400 }, { x: 250, y: 760 }],
    water: [   // разлитый компот — скользко и плохо разгоняется
      { x: 1930, y: 640,  r: 75 },
      { x: 1270, y: 1410, r: 70 },
      { x: 280,  y: 1230, r: 70 },
      { x: 700,  y: 270,  r: 55 },
    ],
    boxSpots: [
      { x: 1860, y: 240 }, { x: 2150, y: 440 }, { x: 1340, y: 1000 }, { x: 1870, y: 990 },
      { x: 1930, y: 1390 }, { x: 930, y: 1330 }, { x: 420, y: 1000 }, { x: 360, y: 500 },
    ],
    theme: {
      surface: 'school',
      table: { rim: 0x8a6a42, top: 0xd7b98e, plank: 0xc9ab7c, shine: 0xe8d0a8 },
      road: { edge: 0x27ae60, asphalt: 0x555b63 },
      floor: { base: 0x4a5548, line: 0x414c40, a: 0x525e4f, b: 0x44503f },
      water: { fill: 0xb5772a, light: 0xd9a24a },   // компот
      mini: { top: 0xd7b98e, rim: 0x8a6a42 },
      big: [
        { tex: 'bigpencil',  x: 700,  y: 600,  a: -35 },
        { tex: 'bigruler',   x: 1700, y: 400,  a: 24 },
        { tex: 'bigblock',   x: 620,  y: 1150, a: 12 },
        { tex: 'bigblock',   x: 1800, y: 1150, a: -18 },
      ],
    },
  },

  /* ---------- 2. ПОЛ С ИГРУШКАМИ ---------- */
  {
    id: 'toys', name: 'ПОЛ С ИГРУШКАМИ', icon: '🧸',
    desc: 'Ковёр посреди комнаты: мягкие кубики, мячи и уточка',
    fallMsg: '⬇ улетел с ковра',
    laps: 3, world: { w: 2400, h: 1600 },
    table: { x: 120, y: 100, w: 2160, h: 1400 },
    wp: [
      { x: 1150, y: 260,  w: 110 },  // 0 — старт/финиш (середина верха)
      { x: 760,  y: 180,  w: 100 },
      { x: 400,  y: 280,  w: 90  },
      { x: 200,  y: 560,  w: 80  },  // левая шпилька
      { x: 460,  y: 800,  w: 70  },
      { x: 860,  y: 660,  w: 70  },  // шикана
      { x: 1200, y: 840,  w: 75  },
      { x: 1020, y: 1120, w: 75  },
      { x: 1280, y: 1380, w: 80  },
      { x: 1700, y: 1250, w: 85  },
      { x: 1930, y: 1390, w: 90  },  // нижний вираж
      { x: 2190, y: 1120, w: 80  },  // правая шпилька
      { x: 2020, y: 880,  w: 75  },
      { x: 2200, y: 560,  w: 75  },  // серпантин
      { x: 1980, y: 300,  w: 90  },
      { x: 1580, y: 220,  w: 100 },
    ],
    cpIdx: [0, 2, 4, 6, 8, 10, 12, 14],
    grid: [[1211, 313], [1227, 235], [1274, 326], [1290, 248]],
    obst: [
      { x: 700,  y: 450,  r: 85, kind: 'ball'  },   // надувной мяч
      { x: 900,  y: 1250, r: 60, kind: 'block' },   // мягкий кубик
      { x: 1600, y: 700,  r: 70, kind: 'ball'  },
      { x: 1600, y: 450,  r: 65, kind: 'duck'  },   // резиновая уточка
      { x: 500,  y: 1100, r: 75, kind: 'block' },
    ],
    ramps: [{ x: 760, y: 180 }, { x: 200, y: 560 }, { x: 1280, y: 1380 }, { x: 1980, y: 300 }],
    water: [   // разлитый сок — скользко
      { x: 400,  y: 280,  r: 75 },
      { x: 2200, y: 560,  r: 70 },
      { x: 1580, y: 220,  r: 55 },
      { x: 1020, y: 1120, r: 65 },
    ],
    boxSpots: [
      { x: 760, y: 180 }, { x: 1150, y: 260 }, { x: 460, y: 800 }, { x: 860, y: 660 },
      { x: 1700, y: 1250 }, { x: 2190, y: 1120 }, { x: 2020, y: 880 }, { x: 1980, y: 300 },
    ],
    theme: {
      surface: 'rug',
      table: { rim: 0x24505c, top: 0x35707e, plank: 0x2d626e, shine: 0x4a8896 },
      road: { edge: 0xf39c12, asphalt: 0x454b53 },
      floor: { base: 0x6e5136, line: 0x5f452c, a: 0x7a5b3e, b: 0x66492f },
      water: { fill: 0xc24a6e, light: 0xe07b98 },   // вишнёвый сок
      mini: { top: 0x35707e, rim: 0x24505c },
      big: [
        { tex: 'bigball',   x: 620,  y: 800,  a: 0 },
        { tex: 'bigblock',  x: 1750, y: 900,  a: -10 },
        { tex: 'bigball',   x: 1100, y: 500,  a: 0 },
        { tex: 'bigblock',  x: 480,  y: 1300, a: 15 },
      ],
    },
  },

  /* ---------- 3. НОЧНОЙ СТАДИОН (свет от фар + фонари) ---------- */
  {
    id: 'night', name: 'НОЧНОЙ СТАДИОН', icon: '🌃',
    desc: 'Тёмная арена: видно только свет фар и фонарей',
    fallMsg: '⬇ улетел в ночную тьму',
    laps: 3, world: { w: 2400, h: 1600 },
    table: { x: 120, y: 100, w: 2160, h: 1400 },
    night: true,   // флаг: сцена рисует тьму + динамический свет
    wp: [
      { x: 1150, y: 260,  w: 110 },  // 0 — старт/финиш
      { x: 1550, y: 180,  w: 100 },
      { x: 1950, y: 260,  w: 90  },
      { x: 2180, y: 520,  w: 80  },
      { x: 2050, y: 780,  w: 70  },  // шикана
      { x: 2200, y: 1040, w: 75  },
      { x: 1950, y: 1300, w: 85  },
      { x: 1600, y: 1420, w: 95  },
      { x: 1300, y: 1300, w: 90  },  // S-поворот
      { x: 1000, y: 1450, w: 90  },
      { x: 650,  y: 1350, w: 95  },
      { x: 350,  y: 1450, w: 95  },
      { x: 200,  y: 1180, w: 85  },
      { x: 420,  y: 930,  w: 75  },  // шикана слева
      { x: 220,  y: 660,  w: 80  },
      { x: 450,  y: 380,  w: 90  },
      { x: 800,  y: 220,  w: 110 },
    ],
    cpIdx: [0, 3, 5, 8, 10, 13, 15, 16],   // 8 CP
    grid: [[1090, 314], [1073, 236], [1032, 327], [1015, 250]],
    obst: [
      { x: 1180, y: 800,  r: 80, kind: 'block' },
      { x: 700,  y: 620,  r: 64, kind: 'ball'  },
      { x: 1700, y: 1000, r: 70, kind: 'ink'   },
      { x: 1620, y: 600,  r: 58, kind: 'block' },
      { x: 900,  y: 1100, r: 66, kind: 'ball'  },
    ],
    ramps: [{ x: 1550, y: 180 }, { x: 200, y: 1180 }, { x: 1300, y: 1300 }, { x: 800, y: 220 },
      { x: 1950, y: 1300 }],
    water: [   // ночные лужи — скользко
      { x: 2180, y: 520,  r: 70 },
      { x: 1000, y: 1450, r: 75 },
      { x: 420,  y: 930,  r: 70 },
      { x: 1950, y: 260,  r: 55 },
    ],
    boxSpots: [
      { x: 1550, y: 180 }, { x: 1150, y: 260 }, { x: 2180, y: 520 }, { x: 1950, y: 1300 },
      { x: 1300, y: 1300 }, { x: 650, y: 1350 }, { x: 220, y: 660 }, { x: 800, y: 220 },
    ],
    // фонари — статичные источники света (рисуются на трассе + светятся)
    lamps: [
      { x: 950,  y: 300,  r: 150 }, { x: 1750, y: 300,  r: 150 },
      { x: 2260, y: 700,  r: 140 }, { x: 2080, y: 1180, r: 140 },
      { x: 1450, y: 1390, r: 150 }, { x: 800,  y: 1430, r: 140 },
      { x: 260,  y: 1300, r: 140 }, { x: 300,  y: 500,  r: 150 },
    ],
    theme: {
      surface: 'night',
      table: { rim: 0x141824, top: 0x1d2334, plank: 0x232a40, shine: 0x2e3852 },
      road: { edge: 0x37e0e8, asphalt: 0x2b303c },
      floor: { base: 0x0a0d16, line: 0x070a12, a: 0x0d1120, b: 0x0b0e1a },
      water: { fill: 0x2a6fb0, light: 0x66aadd },
      mini: { top: 0x1d2334, rim: 0x141824 },
      big: [
        { tex: 'bigblock',  x: 600,  y: 850,  a: -8 },
        { tex: 'bigruler',  x: 1800, y: 850,  a: 12 },
        { tex: 'bigblock',  x: 1250, y: 1550, a: 5 },
      ],
    },
  },
];

/* =====================================================================
   ПОСТРОЕНИЕ КАРТЫ ИЗ СЫРЫХ ДАННЫХ
   ===================================================================== */
function buildTrack(def) {
  const sub = 10;
  const wp = def.wp;
  const hasBranch = !!(def.branchWp && def.branchWp.length);
  // форма маршрута 1: общие WP[0..n-3] + коридор развилки (ГЕОМЕТРИЯ оси).
  // Срез РАНЬШЕ последнего общего WP (n-2) — иначе на стыке получалась
  // шикана (резкий разворот spline у верхнего левого угла).
  const shapeAlt = hasBranch ? wp.slice(0, wp.length - 2).concat(def.branchWp) : wp;
  const smooth = buildSmooth(wp, sub);
  const brSmooth = buildSmooth(shapeAlt, sub);
  const routeSmooth = hasBranch ? [smooth, brSmooth] : [smooth];
  // сегменты осевой для быстрого trackNearest — все маршруты сразу
  const segs = [];
  for (const sm of routeSmooth) {
    const n = sm.length;
    for (let i = 0; i < n; i++) {
      const a = sm[i], b = sm[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y;
      segs.push({ ax: a.x, ay: a.y, dx, dy, len2: dx * dx + dy * dy || 0.001, wa: a.w, wb: b.w });
    }
  }
  // чекпоинты — ОТДЕЛЬНАЯ вещь от формы трассы
  const cpSmI = def.cpIdx.map(i => i * sub);
  const cpList = def.cpIdx.map(i => wp[i]);
  const routes = hasBranch ? [cpList, cpList] : [cpList];
  const routeCpSm = hasBranch ? [cpSmI, cpSmI] : [cpSmI];
  // прогресс по длине осевой WP (для HUD/ rubber-band)
  const cum = [0];
  for (let i = 1; i < wp.length; i++)
    cum.push(cum[i - 1] + Math.hypot(wp[i].x - wp[i - 1].x, wp[i].y - wp[i - 1].y));
  const trackLen = cum[wp.length - 1] + Math.hypot(wp[0].x - wp[wp.length - 1].x, wp[0].y - wp[wp.length - 1].y);
  // НАПРЯЖЁННАЯ дуговая прогрессия по каждой осевой (непрерывный путь px).
  // Позиция в рейтинге не может «перепрыгнуть» из-за дискретных CP.
  const routeCum = routeSmooth.map(sm => {
    const c = [0];
    for (let i = 1; i <= sm.length; i++) {
      const a = sm[i - 1], b = sm[i % sm.length];
      c.push(c[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
    }
    return c;
  });
  // полная длина круга каждой осевой (вместе с замыкающим сегментом)
  const routeLapLen = routeSmooth.map((sm, r) =>
    routeCum[r][routeCum[r].length - 1] +
    Math.hypot(sm[0].x - sm[sm.length - 1].x, sm[0].y - sm[sm.length - 1].y));
  // трамплины: угол вычисляется по направлению ближайшей осевой
  const ramps = def.ramps.map(r => {
    let bi = 0, bd = 1e18, bsm = routeSmooth[0];
    for (const sm of routeSmooth) {
      for (let i = 0; i < sm.length; i++) {
        const d = dist2(r.x, r.y, sm[i].x, sm[i].y);
        if (d < bd) { bd = d; bi = i; bsm = sm; }
      }
    }
    const a = bsm[bi], b = bsm[(bi + 1) % bsm.length];
    return { x: r.x, y: r.y, ang: Math.atan2(b.y - a.y, b.x - a.x) };
  });
  // индекс старта ветки в BR_SMOOTH (для отрисовки коридора и миникарты):
  // отрезвление на WP[n-3], с небольшим запасом назад
  const branchI0 = hasBranch ? (wp.length - 3) * sub - 4 : -1;
  return {
    def, id: def.id, name: def.name, icon: def.icon, desc: def.desc, fallMsg: def.fallMsg,
    theme: def.theme, world: def.world, laps: def.laps, table: def.table,
    night: !!def.night, lamps: def.lamps || [],
    bridge: def.bridge || null,
    tunnel: def.tunnel || null,
    wp, branchWp: def.branchWp || [], hasBranch, branchI0,
    cpSmI, cpList, routes, routeCpSm,
    smooth, norms: computeNorms(smooth), brSmooth, brNorms: computeNorms(brSmooth),
    routeSmooth, segs, cum, trackLen, routeCum, routeLapLen, ramps,
    obst: def.obst, water: def.water, boxSpots: def.boxSpots, grid: def.grid,
  };
}

// реестр карт (постоянный) — переключение только через applyTrack()
const TRACKS = TRACK_DEFS.map(buildTrack);

/* =====================================================================
   АКТИВНАЯ КАРТА. Эти глобалы читают все остальные файлы — при выборе
   карты applyTrack(i) ПЕРЕЗАПИСЫВАЕТ их, поэтому объявлены через let.
   ===================================================================== */
let TRACK, TRACK_IDX;
let WP, BRANCH_WP, TABLE, GRID, OBST, RAMPS, WATER, BOX_SPOTS;
let ROUTES, ROUTE_CP_SMI, SMOOTH, NORMS, BR_SMOOTH, BR_NORMS, ROUTE_SMOOTH;
let SEGS, TRACK_LEN, ROUTE_CUM, ROUTE_LAP_LEN;

function applyTrack(i) {
  TRACK_IDX = i;
  const T = TRACKS[i];
  TRACK = T;
  WP = T.wp; BRANCH_WP = T.branchWp; TABLE = T.table; GRID = T.grid;
  OBST = T.obst; RAMPS = T.ramps; WATER = T.water; BOX_SPOTS = T.boxSpots;
  ROUTES = T.routes; ROUTE_CP_SMI = T.routeCpSm;
  SMOOTH = T.smooth; NORMS = T.norms; BR_SMOOTH = T.brSmooth; BR_NORMS = T.brNorms;
  ROUTE_SMOOTH = T.routeSmooth; SEGS = T.segs;
  TRACK_LEN = T.trackLen; ROUTE_CUM = T.routeCum; ROUTE_LAP_LEN = T.routeLapLen;
}

// старт игры — на карте 0 (ГОНОЧНЫЙ СТОЛ); экран выбора переключит
applyTrack(0);

/* Падение с карты: машина «улетает» вниз (визуально — сжимается,
   см. scene.js), затем респавн у последнего чекпоинта (carCommon). */
function startFall(c, msg) {
  if (c.dead) return;
  c.dead = true; c.falling = true; c.respawnT = 1.6;
  c.vx = 0; c.vy = 0;
  addFeed(c.name + ' ' + (msg || TRACK.fallMsg));
  if (!c.isBot) { Snd.explode(false); setCenter('ВЫПАЛЕНИЕ!\n<span class="sub">респавн…</span>', 1.6); }
}

/* Машина выехалась за край ЦЕЛИКОМ (круг r не касается поверхности)?
   Пока колесо хотя бы частично на карте — ещё не падаем. */
function fullyOffTable(x, y, r) {
  const dx = Math.max(TABLE.x - x, 0, x - (TABLE.x + TABLE.w));
  const dy = Math.max(TABLE.y - y, 0, y - (TABLE.y + TABLE.h));
  return dx * dx + dy * dy > r * r;
}
function insideTable(x, y) {
  return x >= TABLE.x && x <= TABLE.x + TABLE.w && y >= TABLE.y && y <= TABLE.y + TABLE.h;
}

/* Коллизии карты: выехал ЦЕЛИКОМ за край — падение (в полёте край
   перелётный, но приземлились снаружи — падаешь). Препятствия — круговой отскок. */
function trackCollide(c) {
  if (c.airT <= 0 && fullyOffTable(c.x, c.y, c.r)) { startFall(c); return; }
  if (c.airT > 0) {
    // в полёте край можно перелетать; страховка — не улетать далеко от мира
    c.x = clamp(c.x, -160, WORLD.w + 160);
    c.y = clamp(c.y, -160, WORLD.h + 160);
    return;
  }
  for (const o of OBST) {
    const dx = c.x - o.x, dy = c.y - o.y;
    const d = Math.hypot(dx, dy), rs = o.r + c.r;
    if (d < rs && d > 0.01) {
      const nx = dx / d, ny = dy / d;
      c.x = o.x + nx * rs; c.y = o.y + ny * rs;
      const vn = c.vx * nx + c.vy * ny;
      if (vn < 0) {
        c.vx -= 1.6 * vn * nx; c.vy -= 1.6 * vn * ny;
        c.vx *= 0.8; c.vy *= 0.8;
        if (Math.abs(vn) > 180) {
          spawnSparks(c.x, c.y, '#cccccc', 5);
          MR.shake = Math.max(MR.shake, 4);
          Snd.noise(0.12, 0.05, 300, 1);
        }
      }
    }
  }
}

// ближайшее к точке положение на осевой трассы: {d, px, py, w}
function trackNearest(x, y) {
  let bd = 1e18, bpx = 0, bpy = 0, bw = 0;
  for (let i = 0; i < SEGS.length; i++) {
    const s = SEGS[i];
    let t = ((x - s.ax) * s.dx + (y - s.ay) * s.dy) / s.len2;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    const px = s.ax + s.dx * t, py = s.ay + s.dy * t;
    const d = dist2(x, y, px, py);
    if (d < bd) { bd = d; bpx = px; bpy = py; bw = lerp(s.wa, s.wb, t); }
  }
  return { d: Math.sqrt(bd), px: bpx, py: bpy, w: bw };
}