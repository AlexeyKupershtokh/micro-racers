"use strict";
/* =====================================================================
   MICRO RACERS — Phaser 3 сцена: пререндер трассы в текстуру, спрайты
   машин, слои эффектов, миникарта, камера. Логика — в game.js (stepGame),
   здесь только визуал. В headless-тестах файл просто не активен.
   ===================================================================== */
if (typeof window !== 'undefined' && window.Phaser) {

  // разворот точки вокруг (cx,cy) на угол ang
  function rotPt(cx, cy, ang, dx, dy) {
    const c = Math.cos(ang), s = Math.sin(ang);
    return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  }
  // машина «внутри» тоннеля? (прячет sprite + огонь-подсказка «где она»).
  // Только когда машина движется ВДОЛЬ оси тоннеля — машины на эстакаде
  // (перпендикулярно тоннелю) не прячутся.
  function carInTunnel(c) {
    if (!TRACK.tunnel || c.dead || c.airT > 0) return false;
    const tn = TRACK.tunnel;
    const dx = c.x - tn.x, dy = c.y - tn.y;
    const ca = Math.cos(tn.ang), sa = Math.sin(tn.ang);
    const along = dx * ca + dy * sa, lat = -dx * sa + dy * ca;
    return Math.abs(along) < tn.len / 2 - 10 && Math.abs(lat) < tn.w / 2 - 10 &&
      Math.abs(Math.cos(c.angle - tn.ang)) > 0.6;
  }
  // квад ленты между точками i и j по ВЕРШИННЫМ нормалям:
  // соседние квады имеют буквально общие вершины → на поворотах НЕТ щелей
  function ribbonQuad(g, sm, nm, i, j, margin) {
    const a = sm[i], b = sm[j], na = nm[i], nb = nm[j];
    const wa = a.w + margin, wb = b.w + margin;
    // микро-нахлёст вдоль хорды (0.8px с каждого конца): соседние квады
    // перекрываются, антиалиасинг не оставляет тонких швов на стыках
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
    const ex = dx / L * 0.8, ey = dy / L * 0.8;
    g.fillPoints([
      { x: a.x + na.x * wa - ex, y: a.y + na.y * wa - ey },
      { x: b.x + nb.x * wb + ex, y: b.y + nb.y * wb + ey },
      { x: b.x - nb.x * wb + ex, y: b.y - nb.y * wb + ey },
      { x: a.x - na.x * wa - ex, y: a.y - na.y * wa - ey },
    ], true);
  }
  function ribbonQuadN(g, i, margin) {
    ribbonQuad(g, SMOOTH, NORMS, i, (i + 1) % SMOOTH.length, margin);
  }

  // (статичные маркеры чекпоинтов и кольцо-указатель УБРАНЫ: на карте нет
  //  «кругов-чекпоинтов». Логика чекпоинтов не изменилась — они по-прежнему
  //  существуют невидимо, для респавна и засчёта круга)

  // ---------- фоновые текстуры для параллакса ----------
  function buildParallaxTextures(scene) {
    seedReset(4242);
    // ДАЛЬНИЙ ПЛАН: пол комнаты (тайл 512). Цвета — из темы АКТИВНОЙ карты
    // (паркет / школьный линолеум / тёплое дерево). Перестраивается при
    // смене карты (create() удаляет старую копию).
    const fl = TRACK.theme.floor;
    let g = scene.make.graphics({ add: false });
    g.fillStyle(fl.base, 1); g.fillRect(0, 0, 512, 512);
    g.lineStyle(2, fl.line, 0.9);
    for (let y = 0; y <= 512; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.strokePath(); }
    for (let row = 0; row < 8; row++) {
      g.lineStyle(2, fl.line, 0.7);
      const off = (row % 2) * 128;
      for (let x = off; x <= 512; x += 256) {
        g.beginPath(); g.moveTo(x, row * 64); g.lineTo(x, row * 64 + 64); g.strokePath();
      }
    }
    for (let i = 0; i < 90; i++) {
      g.fillStyle(rnd() < 0.5 ? fl.a : fl.b, 0.5);
      g.fillRect(rnd() * 512, ((rnd() * 8) | 0) * 64, 50 + rnd() * 160, 64);
    }
    g.generateTexture('floorTex', 512, 512);
    g.destroy();

    // ПЕРЕДНИЙ ПЛАН больше нет: пыль/боке мешали обзору — удалена.
    // гигантские предметы на ПОЛУ (самый дальний план, scrollFactor 0.55).
    // Строятся ОДИН раз все — для всех карт сразу (key'и уникальны).
    if (scene.textures.exists('bigpencil')) return;

    g = scene.make.graphics({ add: false });
    g.fillStyle(0xe8b23a, 1); g.fillRect(30, 8, 300, 24);            // карандаш
    g.fillStyle(0xd9a52f, 1); g.fillRect(30, 24, 300, 8);
    g.fillStyle(0xe8c9a0, 1);
    g.fillPoints([{ x: 330, y: 8 }, { x: 372, y: 20 }, { x: 330, y: 32 }], true);
    g.fillStyle(0x333333, 1);
    g.fillPoints([{ x: 360, y: 16 }, { x: 372, y: 20 }, { x: 360, y: 24 }], true);
    g.fillStyle(0xd96a6a, 1); g.fillRoundedRect(10, 8, 22, 24, 4);   // ластик
    g.generateTexture('bigpencil', 384, 40);
    g.destroy();

    g = scene.make.graphics({ add: false });
    g.fillStyle(0x4a7fb5, 1); g.fillRoundedRect(0, 0, 150, 60, 10);
    g.fillStyle(0x6b9fd0, 1); g.fillRoundedRect(8, 6, 134, 26, 8);
    g.generateTexture('bigeraser', 150, 60);
    g.destroy();

    g = scene.make.graphics({ add: false });
    g.lineStyle(26, 0x5a3a22, 0.5); g.strokeCircle(130, 130, 112);   // кольцо от кружки
    g.lineStyle(10, 0x6b4527, 0.35); g.strokeCircle(130, 130, 96);
    g.generateTexture('bigring', 260, 260);
    g.destroy();

    g = scene.make.graphics({ add: false });
    g.fillStyle(0xd9b96a, 1); g.fillRoundedRect(0, 0, 300, 46, 6);   // линейка
    g.lineStyle(2, 0x8a6a2a, 0.9);
    for (let x = 10; x < 300; x += 15) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, x % 60 === 10 ? 20 : 12); g.strokePath();
    }
    g.generateTexture('bigruler', 300, 46);
    g.destroy();

    g = scene.make.graphics({ add: false });
    g.fillStyle(0xc94f3d, 1); g.fillRoundedRect(0, 0, 130, 130, 18); // кубик
    g.fillStyle(0xe06a55, 1); g.fillRoundedRect(10, 10, 110, 55, 12);
    g.fillStyle(0xf2d16c, 1); g.fillCircle(65, 90, 24);              // «буква»
    g.generateTexture('bigblock', 130, 130);
    g.destroy();

    g = scene.make.graphics({ add: false });
    g.fillStyle(0xe74c3c, 1); g.fillCircle(90, 90, 88);              // мяч
    g.fillStyle(0xf5f5f5, 1); g.fillCircle(90, 90, 60);
    g.fillStyle(0x3498db, 1); g.fillCircle(90, 90, 32);
    g.fillStyle(0xffffff, 0.5); g.fillEllipse(60, 55, 60, 30);
    g.generateTexture('bigball', 180, 180);
    g.destroy();
  }

  // ---------- пререндер трассы в текстуру 'track' ----------
  function buildTrackTexture(scene) {
    const g = scene.make.graphics({ add: false });
    const W = WORLD.w, H = WORLD.h;
    seedReset(777);
    // (пол больше не рисуем здесь — его кладёт тайл-слой с параллаксом 0.78)
    const TH = TRACK.theme;
    const T = TABLE;
    // тень стола на полу
    g.fillStyle(0x000000, 0.45);
    g.fillRoundedRect(T.x - 26, T.y - 12, T.w + 52, T.h + 56, 46);
    // торец (ободок) стола / ковровая бахрома
    g.fillStyle(TH.table.rim, 1);
    g.fillRoundedRect(T.x - 18, T.y - 18, T.w + 36, T.h + 36, 40);
    // столешница / ворс ковра
    g.fillStyle(TH.table.top, 1);
    g.fillRoundedRect(T.x, T.y, T.w, T.h, 26);
    // доски столешницы / переплетение ковра
    g.lineStyle(2, TH.table.plank, 0.65);
    for (let y = T.y + 90; y < T.y + T.h; y += 90) {
      g.beginPath(); g.moveTo(T.x + 6, y); g.lineTo(T.x + T.w - 6, y); g.strokePath();
    }
    // блик дерева
    for (let i = 0; i < 90; i++) {
      g.fillStyle(TH.table.shine, 0.25);
      g.fillEllipse(T.x + rnd() * T.w, T.y + rnd() * T.h, 120 + rnd() * 260, 10 + rnd() * 22);
    }
    const S = SMOOTH, n = S.length;
    // ---- коридор РАЗВИЛКИ (только у карты с веткой; рисуем ДО главной
    // ленты: у слияния главная дорожка аккуратно накрывает стык) ----
    if (TRACK.hasBranch) {
      const bn = BR_SMOOTH.length, i0 = TRACK.branchI0, i1 = bn;  // от съезда на WP[16] … до финишной линии
      g.fillStyle(TH.road.edge, 1);
      for (let i = i0; i < i1; i++) ribbonQuad(g, BR_SMOOTH, BR_NORMS, i, (i + 1) % bn, 14);
      g.fillStyle(0xf2f2f2, 1);
      for (let i = i0; i < i1; i++) if (Math.floor(i / 3) % 2) ribbonQuad(g, BR_SMOOTH, BR_NORMS, i, (i + 1) % bn, 14);
      g.fillStyle(TH.road.asphalt, 1);
      for (let i = i0; i < i1; i++) ribbonQuad(g, BR_SMOOTH, BR_NORMS, i, (i + 1) % bn, 0);
      g.fillStyle(0xffffff, 0.28);
      for (let i = i0 + 4; i < i1; i += 12) {
        const a = BR_SMOOTH[i], b = BR_SMOOTH[(i + 1) % bn];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        g.fillPoints([
          rotPt(a.x, a.y, ang, 16, 0), rotPt(a.x, a.y, ang, -9, -11),
          rotPt(a.x, a.y, ang, -3, 0), rotPt(a.x, a.y, ang, -9, 11),
        ], true);
      }
      // надпись-стрелка «развилка» у съезда — на осевой коридора,
      // по направлению ветки (иначе стрелка оказывается на главной дороге)
      {
        const ai = i0 + 10, aa = BR_SMOOTH[ai], ab = BR_SMOOTH[ai + 1];
        const aang = Math.atan2(ab.y - aa.y, ab.x - aa.x);
        g.fillStyle(0xffffff, 0.5);
        g.fillPoints([rotPt(aa.x, aa.y, aang, 26, 0), rotPt(aa.x, aa.y, aang, -4, -16),
          rotPt(aa.x, aa.y, aang, 4, 0), rotPt(aa.x, aa.y, aang, -4, 16)], true);
      }
    }
    // Pass 1: гоночный ковёр — цветная основа кромки
    g.fillStyle(TH.road.edge, 1);
    for (let i = 0; i < n; i++) ribbonQuadN(g, i, 14);
    //Pass 1b: белые клетки бордюра (поверх красной)
    g.fillStyle(0xf2f2f2, 1);
    for (let i = 0; i < n; i++) if (Math.floor(i / 3) % 2) ribbonQuadN(g, i, 14);
    // Pass 2: полотно дороги
    g.fillStyle(TH.road.asphalt, 1);
    for (let i = 0; i < n; i++) ribbonQuadN(g, i, 0);
    // Pass 2b: асфальт ветки ПОВЕРХ основной дороги — в зоне слияния
    // коридоры перекрываются, и бордюр главной полосы иначе «перерезал»
    // бы асфальт ветки белой полосой. Перерисовка = асфальт переходит
    // в асфальт без швов.
    if (TRACK.hasBranch) {
      const bn2 = BR_SMOOTH.length;
      for (let i = TRACK.branchI0; i < bn2; i++) ribbonQuad(g, BR_SMOOTH, BR_NORMS, i, (i + 1) % bn2, 0);
    }
    // пятна на асфальте
    for (let i = 0; i < 260; i++) {
      const s = S[(rnd() * n) | 0];
      const x = s.x + (rnd() - 0.5) * s.w * 1.4, y = s.y + (rnd() - 0.5) * s.w * 1.4;
      g.fillStyle(0x000000, 0.05 + rnd() * 0.05);
      g.fillEllipse(x, y, 30 + rnd() * 90, 20 + rnd() * 50);
    }
    // осевая — прерывистая линия
    g.fillStyle(0xffffff, 0.5);
    for (let i = 0; i < n; i += 4) {
      const a = S[i], b = S[(i + 2) % n];
      const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
      g.fillPoints([
        { x: a.x - dy / L * 2.5, y: a.y + dx / L * 2.5 },
        { x: b.x - dy / L * 2.5, y: b.y + dx / L * 2.5 },
        { x: b.x + dy / L * 2.5, y: b.y - dx / L * 2.5 },
        { x: a.x + dy / L * 2.5, y: a.y - dx / L * 2.5 },
      ], true);
    }
    // стрелки направления
    g.fillStyle(0xffffff, 0.28);
    for (let i = 0; i < n; i += 12) {
      const a = S[i], b = S[(i + 1) % n];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      g.fillPoints([
        rotPt(a.x, a.y, ang, 16, 0), rotPt(a.x, a.y, ang, -9, -11),
        rotPt(a.x, a.y, ang, -3, 0), rotPt(a.x, a.y, ang, -9, 11),
      ], true);
    }
  // (статичных маркеров чекпоинтов НЕТ; единственный видимый ориентир —
  //  кольцо на следующем реальном CP, рисуется в renderWorld)
    // ТОННЕЛЬ + ЭСТАКАДА на точке самопересечения трассы (школьный стол):
    // съезжающий коридор уходит ПОД тоннель (тёмная труба с порталами и
    // предупреждающими полосами), а касательный съезд проходит ПОВЕРХ по
    // эстакаде (настил с отбойниками). Машина внутри тоннеля прячется
    // (см. carInTunnel в renderWorld) — эффект «проезда внутрь».
    const rrect = (cx, cy, ang, len, w) => [
      rotPt(cx, cy, ang, -len / 2, -w / 2), rotPt(cx, cy, ang, len / 2, -w / 2),
      rotPt(cx, cy, ang, len / 2, w / 2), rotPt(cx, cy, ang, -len / 2, w / 2)];
    if (TRACK.tunnel) {
      const tn = TRACK.tunnel;
      // тень под трубой
      g.fillStyle(0x000000, 0.32);
      g.fillPoints(rrect(tn.x + 8, tn.y + 11, tn.ang, tn.len + 12, tn.w + 8), true);
      // корпус трубы (стены)
      g.fillStyle(0x949cab, 1);
      g.fillPoints(rrect(tn.x, tn.y, tn.ang, tn.len, tn.w), true);
      g.lineStyle(3, 0x6f7684, 1);
      g.strokePoints(rrect(tn.x, tn.y, tn.ang, tn.len, tn.w), true, true);
      // внутренняя темнота — «глубина» тоннеля
      g.fillStyle(0x14161d, 1);
      g.fillPoints(rrect(tn.x, tn.y, tn.ang, tn.len - 24, tn.w - 30), true);
      // рёбра перекрытия — ощущение длины внутри
      g.fillStyle(0x222630, 1);
      for (let t = -tn.len / 2 + 26; t < tn.len / 2 - 14; t += 30) {
        const rp = rotPt(tn.x, tn.y, tn.ang, t, 0);
        g.fillPoints(rrect(rp.x, rp.y, tn.ang, 7, tn.w - 30), true);
      }
      // порталы: светлая рама + жёлтая предупреждающая полоса у торцов
      for (const sgn of [-1, 1]) {
        const pc = rotPt(tn.x, tn.y, tn.ang, sgn * (tn.len / 2 - 9), 0);
        g.fillStyle(0xc9d0da, 1);
        g.fillPoints(rrect(pc.x, pc.y, tn.ang, 18, tn.w + 4), true);
        const wc = rotPt(tn.x, tn.y, tn.ang, sgn * (tn.len / 2 - 23), 0);
        g.fillStyle(0xf5c518, 1);
        g.fillPoints(rrect(wc.x, wc.y, tn.ang, 9, tn.w - 30), true);
      }
    }
    if (TRACK.bridge) {
      const b = TRACK.bridge;
      const hL = b.len / 2, hW = b.w / 2;
      const P = (t, o) => rotPt(b.x, b.y, b.ang, t, o);
      const Q = (t0, t1, o0, o1) => [P(t0, o0), P(t1, o0), P(t1, o1), P(t0, o1)];
      // 1) многослойная тень — настил «висит» над землёй и тоннелем
      g.fillStyle(0x000000, 0.14);
      g.fillPoints(rrect(b.x + 16, b.y + 20, b.ang, b.len + 40, b.w + 40), true);
      g.fillStyle(0x000000, 0.30);
      g.fillPoints(rrect(b.x + 6, b.y + 9, b.ang, b.len + 10, b.w + 10), true);
      // 2) массивные устоны по торцам (держат настил) + предупреждающая полоса
      for (const sgn of [-1, 1]) {
        const ac = P(sgn * (hL - 10), 0);
        g.fillStyle(0x3f4650, 1);
        g.fillPoints(rrect(ac.x, ac.y, b.ang, 30, b.w + 24), true);
        g.fillStyle(0x565e69, 1);
        g.fillPoints(rrect(ac.x, ac.y, b.ang, 12, b.w + 24), true);
        // жёлто-чёрная предупреждающая кромка устила (лицо, обращённое к трассе)
        const fc = P(sgn * (hL - 24), 0);
        for (let k = 0; k < 6; k++) {
          g.fillStyle(k % 2 ? 0xf5c518 : 0x2a2e36, 1);
          const kp = P(sgn * (hL - 24), -hW + 6 + k * ((b.w - 12) / 6));
          g.fillPoints(rrect(kp.x, kp.y, b.ang, 7, (b.w - 12) / 6), true);
        }
      }
      // 3) боковая грань настила — «толщина», уходящая вниз (главный cue объёма)
      g.fillStyle(0x39404a, 1);
      g.fillPoints([P(-hL, hW), P(hL, hW), P(hL, hW + 15), P(-hL, hW + 15)], true);
      g.fillStyle(0x2c323b, 1);
      g.fillPoints([P(-hL, hW + 15), P(hL, hW + 15), P(hL, hW + 19), P(-hL, hW + 19)], true);
      // 4) настил с подсветкой: светлее к « верхней» кромке, темнее к нижней
      g.fillStyle(0x5c636e, 1);
      g.fillPoints(Q(-hL, hL, -hW, hW), true);
      g.fillStyle(0x6c737e, 0.85);
      g.fillPoints(Q(-hL, hL, -hW, -hW + 18), true);
      g.fillStyle(0x4c535d, 0.85);
      g.fillPoints(Q(-hL, hL, hW - 18, hW), true);
      // 5) швы деформационных сегментов поперёк настила
      g.fillStyle(0x464d57, 0.8);
      for (let t = -hL + 40; t < hL - 26; t += 52) g.fillPoints(Q(t - 2, t + 2, -hW + 10, hW - 10), true);
      // 6) отбойники-ограждения: тень + светлая кромка + объёмные стойки
      for (const sgn of [-1, 1]) {
        const o = sgn * (hW - 6);
        g.fillStyle(0x000000, 0.22);
        g.fillPoints(Q(-hL + 10, hL - 10, o - sgn, o + sgn * 8), true);
        g.fillStyle(0xd9dee6, 1);
        g.fillPoints(Q(-hL + 10, hL - 10, o - 4, o + 4), true);
        g.fillStyle(0xf3f6fa, 1);
        g.fillPoints(Q(-hL + 10, hL - 10, o - 4, o - 1), true);
        for (let t = -hL + 22; t < hL - 8; t += 32) {
          const pp = P(t, o);
          g.fillStyle(0x000000, 0.28); g.fillRect(pp.x - 4, pp.y - 1, 9, 9);
          g.fillStyle(0x7d8590, 1); g.fillRect(pp.x - 3, pp.y - 4, 7, 7);
        }
      }
      // 7) разметка: жёлтая осевая + белые боковые кромки
      g.fillStyle(0xf5c518, 0.55);
      for (let t = -hL + 26; t < hL - 22; t += 42) g.fillPoints(Q(t - 10, t + 10, -2.5, 2.5), true);
      g.fillStyle(0xe8ecf2, 0.5);
      g.fillPoints(Q(-hL + 14, hL - 14, -hW + 14, -hW + 18), true);
      g.fillPoints(Q(-hL + 14, hL - 14, hW - 18, hW - 14), true);
    }
    // лужи (цвет — из темы: вода / компот / вишнёвый сок)
    for (const w of WATER) {
      g.fillStyle(TH.water.fill, 0.65); g.fillEllipse(w.x, w.y, w.r * 2, w.r * 1.6);
      g.fillStyle(TH.water.light, 0.4); g.fillEllipse(w.x - w.r * 0.2, w.y - w.r * 0.15, w.r * 1.1, w.r * 0.8);
    }
    // мебель на столе (между ковром и трамплинами)
    for (const o of OBST) {
      if (o.kind === 'mug') {
        g.fillStyle(0x000000, 0.3); g.fillEllipse(o.x + 10, o.y + 12, o.r * 2.1, o.r * 1.7);
        g.fillStyle(0xe8e2d8, 1); g.fillCircle(o.x, o.y, o.r);
        g.lineStyle(10, 0xe8e2d8, 1); g.strokeCircle(o.x + o.r + 14, o.y, 26);   // ручка
        g.fillStyle(0x5a3220, 1); g.fillCircle(o.x, o.y, o.r - 14);              // кофе
        g.fillStyle(0x7a4a30, 1); g.fillEllipse(o.x - 8, o.y - 8, o.r, o.r * 0.7);
      } else if (o.kind === 'book') {
        const ang = (o.x * 7 + o.y) % 3;   // детерминированный «случайный» угол
        g.fillStyle(0x000000, 0.3);
        g.fillPoints([rotPt(o.x + 8, o.y + 10, ang, -o.r, -o.r * 0.7), rotPt(o.x + 8, o.y + 10, ang, o.r, -o.r * 0.7),
          rotPt(o.x + 8, o.y + 10, ang, o.r, o.r * 0.7), rotPt(o.x + 8, o.y + 10, ang, -o.r, o.r * 0.7)], true);
        g.fillStyle(o.r > 70 ? 0x7a3b2e : 0x2e5a7a, 1);
        g.fillPoints([rotPt(o.x, o.y, ang, -o.r, -o.r * 0.7), rotPt(o.x, o.y, ang, o.r, -o.r * 0.7),
          rotPt(o.x, o.y, ang, o.r, o.r * 0.7), rotPt(o.x, o.y, ang, -o.r, o.r * 0.7)], true);
        g.fillStyle(0xf2ead8, 1);   // страницы
        g.fillPoints([rotPt(o.x, o.y, ang, -o.r + 8, -o.r * 0.7 + 5), rotPt(o.x, o.y, ang, o.r - 4, -o.r * 0.7 + 5),
          rotPt(o.x, o.y, ang, o.r - 4, o.r * 0.7 - 5), rotPt(o.x, o.y, ang, -o.r + 8, o.r * 0.7 - 5)], true);
        g.fillStyle(o.r > 70 ? 0x7a3b2e : 0x2e5a7a, 1);
        g.fillPoints([rotPt(o.x, o.y, ang, -o.r, -o.r * 0.7), rotPt(o.x, o.y, ang, o.r - 10, -o.r * 0.7),
          rotPt(o.x, o.y, ang, o.r - 10, o.r * 0.7), rotPt(o.x, o.y, ang, -o.r, o.r * 0.7)], true);
      } else if (o.kind === 'pencil') {
        // школьный карандаш: тело + деревянный кончик + грифель + ластик
        const L = o.r * 1.5, Wd = o.r * 0.55, ang = (o.x * 7 + o.y) % 3;
        const qp = (ox, oy) => [rotPt(ox, oy, ang, -L, -Wd), rotPt(ox, oy, ang, L, -Wd),
          rotPt(ox, oy, ang, L, Wd), rotPt(ox, oy, ang, -L, Wd)];
        g.fillStyle(0x000000, 0.3); g.fillPoints(qp(o.x + 8, o.y + 10), true);
        g.fillStyle(0xe8b23a, 1); g.fillPoints(qp(o.x, o.y), true);
        g.fillStyle(0xd9a52f, 1); g.fillPoints(qp(o.x, o.y).slice(0, 2).concat(
          [rotPt(o.x, o.y, ang, L, 0), rotPt(o.x, o.y, ang, -L, 0)]), true);
        g.fillStyle(0xe8c9a0, 1);
        g.fillPoints([rotPt(o.x, o.y, ang, L, -Wd), rotPt(o.x, o.y, ang, L + o.r * 0.45, 0),
          rotPt(o.x, o.y, ang, L, Wd)], true);
        g.fillStyle(0x333333, 1);
        g.fillPoints([rotPt(o.x, o.y, ang, L + o.r * 0.22, -Wd * 0.34), rotPt(o.x, o.y, ang, L + o.r * 0.45, 0),
          rotPt(o.x, o.y, ang, L + o.r * 0.22, Wd * 0.34)], true);
        g.fillStyle(0xd96a6a, 1);
        g.fillPoints([rotPt(o.x, o.y, ang, -L - 16, -Wd), rotPt(o.x, o.y, ang, -L, -Wd),
          rotPt(o.x, o.y, ang, -L, Wd), rotPt(o.x, o.y, ang, -L - 16, Wd)], true);
      } else if (o.kind === 'ruler') {
        // линейка: длинная плашка с делениями
        const L = o.r * 1.6, Wd = o.r * 0.42, ang = (o.x * 7 + o.y) % 3;
        const qp = (ox, oy) => [rotPt(ox, oy, ang, -L, -Wd), rotPt(ox, oy, ang, L, -Wd),
          rotPt(ox, oy, ang, L, Wd), rotPt(ox, oy, ang, -L, Wd)];
        g.fillStyle(0x000000, 0.3); g.fillPoints(qp(o.x + 8, o.y + 10), true);
        g.fillStyle(0xd9b96a, 1); g.fillPoints(qp(o.x, o.y), true);
        g.lineStyle(2, 0x8a6a2a, 0.9);
        for (let t = -L + 10; t < L; t += 16) {
          const p1 = rotPt(o.x, o.y, ang, t, -Wd), p2 = rotPt(o.x, o.y, ang, t, -Wd + (Math.round((t + L) / 16) % 4 ? 8 : 16));
          g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.strokePath();
        }
      } else if (o.kind === 'eraser') {
        // школьный ластик: синяя плашка со светлой полосой
        const L = o.r, Wd = o.r * 0.6, ang = (o.x * 7 + o.y) % 3;
        const qp = (ox, oy) => [rotPt(ox, oy, ang, -L, -Wd), rotPt(ox, oy, ang, L, -Wd),
          rotPt(ox, oy, ang, L, Wd), rotPt(ox, oy, ang, -L, Wd)];
        g.fillStyle(0x000000, 0.3); g.fillPoints(qp(o.x + 8, o.y + 10), true);
        g.fillStyle(0x4a7fb5, 1); g.fillPoints(qp(o.x, o.y), true);
        g.fillStyle(0x6b9fd0, 1); g.fillPoints([rotPt(o.x, o.y, ang, -L, -Wd), rotPt(o.x, o.y, ang, L, -Wd),
          rotPt(o.x, o.y, ang, L, 0), rotPt(o.x, o.y, ang, -L, 0)], true);
      } else if (o.kind === 'ink') {
        // чернильница: тёмный сосуд с горлышком
        g.fillStyle(0x000000, 0.3); g.fillEllipse(o.x + 8, o.y + 10, o.r * 2, o.r * 1.6);
        g.fillStyle(0x2b3a55, 1); g.fillCircle(o.x, o.y, o.r);
        g.fillStyle(0x1b2740, 1); g.fillCircle(o.x, o.y - o.r * 0.55, o.r * 0.45);
        g.fillStyle(0x3d5378, 1); g.fillEllipse(o.x - o.r * 0.3, o.y - o.r * 0.2, o.r * 0.7, o.r * 0.45);
      } else if (o.kind === 'ball') {
        // надувной мяч: цветной с белым поясом и бликом
        g.fillStyle(0x000000, 0.3); g.fillEllipse(o.x + 8, o.y + 10, o.r * 2.05, o.r * 1.7);
        g.fillStyle(0xe74c3c, 1); g.fillCircle(o.x, o.y, o.r);
        g.fillStyle(0xf5f5f5, 1); g.fillEllipse(o.x, o.y, o.r * 2, o.r * 0.9);
        g.fillStyle(0x3498db, 1); g.fillCircle(o.x, o.y, o.r * 0.45);
        g.fillStyle(0xffffff, 0.55); g.fillEllipse(o.x - o.r * 0.35, o.y - o.r * 0.35, o.r * 0.8, o.r * 0.45);
      } else if (o.kind === 'block') {
        // мягкий кубик
        const L = o.r * 0.95, ang = (o.x * 7 + o.y) % 3;
        const qp = (ox, oy) => [rotPt(ox, oy, ang, -L, -L), rotPt(ox, oy, ang, L, -L),
          rotPt(ox, oy, ang, L, L), rotPt(ox, oy, ang, -L, L)];
        g.fillStyle(0x000000, 0.3); g.fillPoints(qp(o.x + 8, o.y + 10), true);
        g.fillStyle(0xc94f3d, 1); g.fillPoints(qp(o.x, o.y), true);
        g.fillStyle(0xe06a55, 1); g.fillPoints([rotPt(o.x, o.y, ang, -L, -L), rotPt(o.x, o.y, ang, L, -L),
          rotPt(o.x, o.y, ang, L, 0), rotPt(o.x, o.y, ang, -L, 0)], true);
        g.fillStyle(0xf2d16c, 1); g.fillCircle(o.x, o.y, L * 0.4);
      } else if (o.kind === 'duck') {
        // резиновая уточка
        g.fillStyle(0x000000, 0.3); g.fillEllipse(o.x + 8, o.y + 10, o.r * 2.1, o.r * 1.7);
        g.fillStyle(0xf5c518, 1); g.fillEllipse(o.x, o.y + o.r * 0.15, o.r * 2, o.r * 1.5);   // тело
        g.fillStyle(0xf5c518, 1); g.fillCircle(o.x + o.r * 0.45, o.y - o.r * 0.55, o.r * 0.62); // голова
        g.fillStyle(0xe67e22, 1);   // клюв
        g.fillPoints([rotPt(o.x + o.r * 0.95, o.y - o.r * 0.55, 0, 0, -7), rotPt(o.x + o.r * 0.95, o.y - o.r * 0.55, 0, 20, 0),
          rotPt(o.x + o.r * 0.95, o.y - o.r * 0.55, 0, 0, 7)], true);
        g.fillStyle(0x222222, 1); g.fillCircle(o.x + o.r * 0.6, o.y - o.r * 0.68, 4);   // глаз
      }
    }
    // трамплины
    for (const r of RAMPS) {
      g.fillStyle(0x39424e, 1);
      g.fillPoints([rotPt(r.x, r.y, r.ang, -34, -28), rotPt(r.x, r.y, r.ang, 34, -28),
        rotPt(r.x, r.y, r.ang, 34, 28), rotPt(r.x, r.y, r.ang, -34, 28)], true);
      g.fillStyle(0xffb347, 0.9);
      for (let k = 0; k < 3; k++) {
        const bx = -24 + k * 15;
        g.fillPoints([rotPt(r.x, r.y, r.ang, bx, -17), rotPt(r.x, r.y, r.ang, bx + 13, 0),
          rotPt(r.x, r.y, r.ang, bx, 17)], true);
      }
    }
    // фонари (ночная карта): столб + светящаяся голова + лунка света на земле
    if (TRACK.night) {
      for (const l of TRACK.lamps) {
        g.fillStyle(0x05070d, 0.5); g.fillEllipse(l.x, l.y, l.r * 1.7, l.r * 1.3);
        g.fillStyle(0x3a4150, 1); g.fillCircle(l.x + 6, l.y + 6, 7);
        g.fillStyle(0x11141c, 1); g.fillCircle(l.x, l.y, 8);
        g.fillStyle(0xffe9a0, 1); g.fillCircle(l.x, l.y, 5);
        g.fillStyle(0xfff6cf, 0.9); g.fillCircle(l.x - 1, l.y - 1, 2.5);
      }
    }
    // шахматная линия старта/финиша поперёк дороги у WP[0]
    {
      const a = WP[0], b = WP[1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const cw = 15; // размер клетки
      const cols = Math.floor((a.w * 2) / cw);
      for (let row = 0; row < 2; row++) for (let col = 0; col < cols; col++) {
        g.fillStyle((row + col) % 2 ? 0x111111 : 0xeeeeee, 1);
        const u = -a.w + col * cw, v = -cw + row * cw;
        g.fillPoints([rotPt(a.x, a.y, ang, v, u), rotPt(a.x, a.y, ang, v + cw, u),
          rotPt(a.x, a.y, ang, v + cw, u + cw), rotPt(a.x, a.y, ang, v, u + cw)], true);
      }
    }
    g.generateTexture('track', W, H);
    g.destroy();
  }

  // ---------- текстуры машин/бокса/тени ----------
  function buildCarTextures(scene) {
    DEFS.forEach((d, i) => {
      const base = hexNum(d[0]);
      const g = scene.make.graphics({ add: false });
      g.fillStyle(0x14161a, 1);                       // колёса
      g.fillRect(7, 1, 10, 6); g.fillRect(27, 1, 10, 6);
      g.fillRect(7, 23, 10, 6); g.fillRect(27, 23, 10, 6);
      g.fillStyle(shadeInt(base, 0.55), 1);          // спойлер
      g.fillRect(1, 5, 4, 20);
      g.fillStyle(base, 1);                          // корпус
      g.fillRoundedRect(3, 4, 36, 22, 7);
      g.fillStyle(0xffffff, 0.25); g.fillRect(7, 12, 28, 6);   // полоса
      g.fillStyle(0xa8dcff, 0.9);                    // кабина
      g.fillRoundedRect(19, 9, 11, 12, 3);
      g.fillStyle(0xffe9a0, 1);                      // фары
      g.fillRect(37, 7, 3, 4); g.fillRect(37, 19, 3, 4);
      g.generateTexture('car' + i, 44, 30);
      g.destroy();
    });
    let g = scene.make.graphics({ add: false });
    g.fillStyle(0xf5b301, 1); g.fillRoundedRect(0, 0, 26, 26, 5);
    g.lineStyle(2, 0xffffff, 1); g.strokeRoundedRect(1, 1, 24, 24, 5);
    g.generateTexture('box', 26, 26); g.destroy();

    g = scene.make.graphics({ add: false });
    g.fillStyle(0x000000, 0.35); g.fillEllipse(18, 11, 36, 20);
    g.generateTexture('shadow', 36, 22); g.destroy();
  }

  // ---------- сцена ----------
  class RaceScene extends Phaser.Scene {
    constructor() { super('race'); }

    create() {
      // при смене карты перестраиваем текстуры под новую тему/геометрию
      if (this.textures.exists('track')) this.textures.remove('track');
      if (this.textures.exists('floorTex')) this.textures.remove('floorTex');
      buildTrackTexture(this);
      buildCarTextures(this);
      buildParallaxTextures(this);
      // сама трасса (стол + ленты + чекпоинты) — поверх пола
      this.add.image(0, 0, 'track').setOrigin(0, 0).setDepth(0);
      // ДАЛЬНИЙ ПЛАН: пол — тайл-слой, движется медленнее камеры (0.78)
      this.floorBg = this.add.tileSprite(0, 0, 16, 16, 'floorTex')
        .setOrigin(0).setScrollFactor(0).setDepth(-5);
      // гигантские предметы на полу — ещё дальше (0.55); список — из темы карты
      for (const o of TRACK.theme.big)
        this.add.image(o.x, o.y, o.tex).setAngle(o.a).setScrollFactor(0.55).setDepth(-4);
      this.add.text(1200, 800, 'MICRO RACERS', {
        fontFamily: 'Arial Black, Arial', fontSize: '92px', color: '#ffffff',
      }).setOrigin(0.5).setAlpha(0.08).setDepth(0);
      this.add.text(1200, 880, '· GRAND PRIX ·', {
        fontFamily: 'Arial', fontSize: '34px', color: '#ffffff',
      }).setOrigin(0.5).setAlpha(0.08).setDepth(0);

      this.skidG = this.add.graphics().setDepth(1);
      this.fxG = this.add.graphics().setDepth(9);   // выше ночной тьмы (кольцо CP/HP видны)
      this.miniG = this.add.graphics().setDepth(50).setScrollFactor(0);

      // НОЧНАЯ КАРТА: тьма поверх мира + динамический свет (фары/фонари)
      if (this.textures.exists('lightmask')) this.textures.remove('lightmask');
      this.lightImg = null;
      if (TRACK.night) {
        this.lightTex = this.textures.createCanvas('lightmask',
          Math.max(2, this.scale.width), Math.max(2, this.scale.height));
        this.lightImg = this.add.image(0, 0, 'lightmask')
          .setOrigin(0).setScrollFactor(0).setDepth(8);
      }

      // боксы
      this.boxSpr = MR.boxes.map(b => ({
        spr: this.add.image(b.x, b.y, 'box').setDepth(3),
        txt: this.add.text(b.x, b.y, '?', { fontFamily: 'Arial', fontSize: '17px',
          fontStyle: 'bold', color: '#111111' }).setOrigin(0.5).setDepth(3),
      }));
      // машины: тень + спрайт + имя
      this.carVis = MR.cars.map((c, i) => ({
        sh: this.add.image(c.x, c.y, 'shadow').setDepth(2),
        spr: this.add.image(c.x, c.y, 'car' + i).setDepth(4),
        txt: this.add.text(c.x, c.y - 30, c.name, { fontFamily: 'Arial',
          fontSize: '11px', fontStyle: 'bold', color: c.isBot ? '#cfd8dc' : '#ffffff' })
          .setOrigin(0.5).setDepth(7),
      }));

      this.cameras.main.setBounds(0, 0, WORLD.w, WORLD.h);
      this._cx = MR.cars[0].x; this._cy = MR.cars[0].y;
      // миникарта: трасса в экранных координатах (фикс. масштаб)
      this.mmW = 210; this.mmH = Math.round(this.mmW * WORLD.h / WORLD.w);
      this.mmPath = SMOOTH.map(s => ({ x: s.x / WORLD.w * this.mmW, y: s.y / WORLD.h * this.mmH }));
      // ветка развилки на миникарте — только у карты с веткой (от branchI0 до конца)
      this.mmPathBr = [];
      if (TRACK.hasBranch) {
        for (let i = TRACK.branchI0; i < BR_SMOOTH.length; i++) {
          const s = BR_SMOOTH[i];
          this.mmPathBr.push({ x: s.x / WORLD.w * this.mmW, y: s.y / WORLD.h * this.mmH });
        }
      }
    }

    update(time, ms) {
      const dt = Math.min(0.045, ms / 1000);
      MR.stepGame(dt);
      this.renderWorld();
    }

    renderWorld() {
      const cars = MR.cars, p = cars[0];
      const VW = this.scale.width, VH = this.scale.height;
      // камера с упреждением и тряской
      const lookX = p.x + p.vx * 0.22, lookY = p.y + p.vy * 0.22;
      this._cx = lerp(this._cx, lookX, 0.12); this._cy = lerp(this._cy, lookY, 0.12);
      let camX = WORLD.w > VW ? clamp(this._cx, VW / 2, WORLD.w - VW / 2) : WORLD.w / 2;
      let camY = WORLD.h > VH ? clamp(this._cy, VH / 2, WORLD.h - VH / 2) : WORLD.h / 2;
      const sx = (Math.random() - 0.5) * MR.shake * 2, sy = (Math.random() - 0.5) * MR.shake * 2;
      this.cameras.main.centerOn(camX + sx, camY + sy);

      // ПАРАЛЛАКС: пол катится медленнее камеры (дальний план)
      if (this.floorBg.width !== VW || this.floorBg.height !== VH) {
        this.floorBg.setSize(VW, VH);
      }
      this.floorBg.tilePositionX = (camX + sx) * 0.78;
      this.floorBg.tilePositionY = (camY + sy) * 0.78;

      // машины
      cars.forEach((c, i) => {
        const v = this.carVis[i];
        v.spr.setPosition(c.x, c.y).setRotation(c.angle);
        // ТОННЕЛЬ: машина внутри трубы прячется — sprite/тень/имя (эффект
        // «проезда внутрь»: заехала в один портал — выехала из другого).
        // Машины на эстакаде не прячутся (курс перпендикулярен тоннелю).
        if (carInTunnel(c)) {
          v.spr.setVisible(false); v.sh.setVisible(false); v.txt.setVisible(false);
          return;
        }
        v.spr.setVisible(true); v.sh.setVisible(true);
        if (c.dead && c.falling) {
          // падение со стола: машинка «улетает вниз» — сжимается и тает
          const s = clamp(c.respawnT / 1.3, 0.05, 1);
          v.spr.setScale(s).setAlpha(s * 0.9).clearTint();
          v.sh.setVisible(false); v.txt.setVisible(false);
          return;
        }
        if (c.dead) { v.spr.setAlpha(0.3).setTint(0x333333).setScale(1); v.txt.setVisible(false); }
        else {
          v.spr.setAlpha(1).clearTint();
          if (c.hitFlash > 0) v.spr.setTintFill(0xffffff); else v.spr.clearTint();
          v.txt.setVisible(true).setPosition(c.x, c.y - 30);
        }
        const air = c.airT > 0 ? Math.sin(Math.PI * clamp(1 - c.airT / c.airDur, 0, 1)) : 0;
        v.spr.setScale(1 + air * 0.4);
        v.sh.setPosition(c.x + 5 + air * 8, c.y + 8 + air * 10).setScale(1 + air * 0.5)
          .setAlpha(c.dead ? 0.15 : 0.9 - air * 0.4);
      });

      // боксы
      MR.boxes.forEach((b, i) => {
        const v = this.boxSpr[i];
        v.spr.setVisible(b.active).setPosition(b.x, b.y).setRotation(b.rot);
        v.txt.setVisible(b.active).setPosition(b.x, b.y);
      });

      // скидмарки
      const sg = this.skidG; sg.clear();
      sg.lineStyle(4, 0x14141a, 0.5);
      for (const s of MR.skids) {
        if (s.t <= 0) continue;
        sg.lineAlpha = clamp(s.t / 5, 0, 1) * 0.5;
        sg.beginPath(); sg.moveTo(s.x1, s.y1); sg.lineTo(s.x2, s.y2); sg.strokePath();
      }

      // эффекты: мины, пули, щиты, HP, частицы, пламя, стрелка к CP
      const g = this.fxG; g.clear();
      // цветные ореолы-«свет» от снарядов и мин (видны на ВСЕХ картах,
      // днём — как свечение, ночью суммируется с маской света)
      for (const b of MR.bullets) {
        if (b.type === 'rocket') { g.fillStyle(0xffa03c, 0.22); g.fillCircle(b.x, b.y, 46); }
        else { g.fillStyle(0xffe650, 0.15); g.fillCircle(b.x, b.y, 22); }
      }
      for (const m of MR.mines) {
        if (m.arm <= 0) {
          const a = 0.12 + 0.1 * Math.sin(performance.now() / 120);
          g.fillStyle(0xff3b30, a); g.fillCircle(m.x, m.y, 34);
        }
      }
      for (const m of MR.mines) {
        const armed = m.arm <= 0;
        const blink = armed && Math.sin(performance.now() / 120) > 0;
        g.fillStyle(armed ? (blink ? 0xff3b30 : 0xaa0022) : 0x666666, 1);
        g.fillCircle(m.x, m.y, 9);
        g.lineStyle(2, 0x111111, 1); g.strokeCircle(m.x, m.y, 9);
        g.fillStyle(0x333333, 1); g.fillCircle(m.x, m.y, 4);
      }
      for (const b of MR.bullets) {
        if (b.type === 'rocket') {
          const ang = Math.atan2(b.vy, b.vx);
          g.fillStyle(0xffa03c, 0.6);
          g.fillPoints([rotPt(b.x, b.y, ang, -8, 0), rotPt(b.x, b.y, ang, -20, -4),
            rotPt(b.x, b.y, ang, -20, 4)], true);
          g.fillStyle(0xeeeeee, 1);
          g.fillPoints([rotPt(b.x, b.y, ang, -9, -3.5), rotPt(b.x, b.y, ang, 9, -3.5),
            rotPt(b.x, b.y, ang, 9, 3.5), rotPt(b.x, b.y, ang, -9, 3.5)], true);
          g.fillStyle(0xff5555, 1);
          g.fillPoints([rotPt(b.x, b.y, ang, 5, -3.5), rotPt(b.x, b.y, ang, 10, 0),
            rotPt(b.x, b.y, ang, 5, 3.5)], true);
        } else {
          const sp = Math.hypot(b.vx, b.vy) || 1, l = 10;
          g.lineStyle(2.5, 0xffe650, 0.9);
          g.beginPath(); g.moveTo(b.x, b.y);
          g.lineTo(b.x - b.vx / sp * l, b.y - b.vy / sp * l); g.strokePath();
        }
      }
      for (const c of cars) {
        if (c.dead) continue;
        // машина внутри тоннеля — слабый огонь-подсказка «где она»
        // (внутрь трубы темно, sprite скрыт)
        if (TRACK.tunnel && carInTunnel(c)) {
          g.fillStyle(0xffe9a0, 0.08); g.fillCircle(c.x, c.y, 30);
        }
        if (c.boostT > 0) {
          const ang = c.angle;
          g.fillStyle(0xff9632, 0.5 + Math.random() * 0.5);
          g.fillPoints([rotPt(c.x, c.y, ang, -18, -5), rotPt(c.x, c.y, ang, -30 - Math.random() * 10, 0),
            rotPt(c.x, c.y, ang, -18, 5)], true);
        }
        if (c.shieldT > 0) {
          const a = 0.35 + 0.25 * Math.sin(performance.now() / 90);
          g.lineStyle(3, 0x6edcff, a); g.strokeCircle(c.x, c.y, 27);
          g.lineStyle(7, 0x6edcff, a * 0.4); g.strokeCircle(c.x, c.y, 27);
        }
        // HP-бар
        if (!c.finished) {
          const hpc = c.hp > 50 ? 0x2ecc71 : (c.hp > 25 ? 0xf39c12 : 0xe74c3c);
          g.fillStyle(0x000000, 0.6); g.fillRect(c.x - 20, c.y - 26, 40, 5);
          g.fillStyle(hpc, 1); g.fillRect(c.x - 20, c.y - 26, 40 * clamp(c.hp, 0, 100) / 100, 5);
        }
      }
      // частицы
      for (const pt of MR.particles) {
        const a = clamp(pt.life / (pt.max || 1), 0, 1) * pt.a0;
        if (pt.ring) {
          g.lineStyle(4, hexNum(pt.color), a);
          g.strokeCircle(pt.x, pt.y, (1 - a) * 70 + 10);
          continue;
        }
        g.fillStyle(hexNum(pt.color), a);
        const s = pt.size * (0.5 + a * 0.5);
        g.fillRect(pt.x - s / 2, pt.y - s / 2, s, s);
      }
      // Кольцо СЛЕДУЮЩЕГО реального чекпоинта (единственный видимый ориентир):
      // радиус кольца = ТОЧНАЯ зона срабатывания CP (t.w + 70) — проехал через
      // кольцо = чекпоинт засчитан. Кольцо краснеет, если чекпоинт остался
      // позади («пропустил — возвращайся!»). Статичных маркеров НЕТ.
      if (!p.finished) {
        const R = ROUTES[p.route];
        const t = R[p.cp % R.length];
        const dx = t.x - p.x, dy = t.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        const fwd = (dx * Math.cos(p.angle) + dy * Math.sin(p.angle)) / d;
        const missed = fwd < -0.3 && d > t.w + 130;
        const col = missed ? 0xff3b30 : 0xffd54a;
        const pulse = 0.4 + 0.22 * Math.sin(performance.now() / 220);
        g.lineStyle(5, col, pulse);
        g.strokeCircle(t.x, t.y, t.w + 70);
        g.lineStyle(2, col, pulse * 0.5);
        g.strokeCircle(t.x, t.y, t.w + 30);
        // стрелка к чекпоинту
        const ang = Math.atan2(dy, dx);
        g.fillStyle(col, 0.55);
        g.fillPoints([rotPt(p.x, p.y, ang, 44, 0), rotPt(p.x, p.y, ang, 34, -7),
          rotPt(p.x, p.y, ang, 34, 7)], true);
      }

      this.renderMinimap();
      if (TRACK.night && this.lightTex) this.renderNight();
    }

    /* ДИНАМИЧЕСКОЕ ОСВЕЩЕНИЕ (ночная карта): canvas-маска тьмы;
       из неё «вырезаются» (destination-out) конусы фар всех машин,
       лунки фонарей и Small-свечение вокруг каждой машинки. */
    renderNight() {
      const tex = this.lightTex;
      if (tex.width !== this.scale.width || tex.height !== this.scale.height) {
        tex.setSize(Math.max(2, this.scale.width), Math.max(2, this.scale.height));
      }
      const ctx = tex.getContext();
      const W = tex.width, H = tex.height;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(5, 7, 16, 0.93)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'destination-out';
      const cam = this.cameras.main;
      const ox = -cam.scrollX, oy = -cam.scrollY;
      // лунки фонарей (слегка «дышат»)
      const tt = performance.now();
      TRACK.lamps.forEach((l, i) => {
        const r = l.r * (0.96 + 0.04 * Math.sin(tt / 480 + i * 2.1));
        const g = ctx.createRadialGradient(l.x + ox, l.y + oy, r * 0.15, l.x + ox, l.y + oy, r);
        g.addColorStop(0, 'rgba(0,0,0,0.95)');
        g.addColorStop(0.7, 'rgba(0,0,0,0.55)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(l.x + ox, l.y + oy, r, 0, Math.PI * 2); ctx.fill();
      });
      // конусы фар: у игрока длиннее и ярче, у ботов — короче
      const cone = (x, y, ang, len, spread, str) => {
        const sx = x + ox, sy = y + oy;
        const g = ctx.createRadialGradient(sx, sy, 14, sx, sy, len);
        g.addColorStop(0, 'rgba(0,0,0,' + str + ')');
        g.addColorStop(0.75, 'rgba(0,0,0,' + (str * 0.5) + ')');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.arc(sx, sy, len, ang - spread, ang + spread);
        ctx.closePath(); ctx.fill();
      };
      const glow = (x, y, r, str) => {
        const sx = x + ox, sy = y + oy;
        const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, r);
        g.addColorStop(0, 'rgba(0,0,0,' + str + ')');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      };
      MR.cars.forEach((c, i) => {
        if (c.dead || c.falling) return;
        const isP = i === 0;
        // 3D-эффект в прыжке: машина поднимается, а свет фар падает
        // на землю как в 3D — конус уезжает вперёд, уже и дальше,
        // собственное свечение под машиной сжимается (высота)
        const air = c.airT > 0 ? Math.sin(Math.PI * clamp(1 - c.airT / c.airDur, 0, 1)) : 0;
        const len = (isP ? 380 : 260) * (1 + air * 0.45);
        const spread = (isP ? 0.46 : 0.38) * (1 - air * 0.35);
        const off = air * 70;   // пятно света «приземляется» впереди машины
        cone(c.x + Math.cos(c.angle) * off, c.y + Math.sin(c.angle) * off,
          c.angle, len, spread, isP ? 1 : 0.85);
        glow(c.x, c.y, (isP ? 95 : 70) * (1 - air * 0.55), 0.9);
        if (c.boostT > 0) glow(c.x, c.y, 140, 0.7);   // вспышка нитро освещает вокруг
      });
      // свет от снарядов: ракеты — яркие и большие, обычные пули — маленькие,
      // мины — мигающие (только после взведения)
      for (const b of MR.bullets) {
        if (b.type === 'rocket') glow(b.x, b.y, 130, 0.95);
        else glow(b.x, b.y, 55, 0.6);
      }
      for (const m of MR.mines) {
        const blink = m.arm <= 0 ? (0.55 + 0.45 * Math.sin(tt / 90)) : 0.35;
        glow(m.x, m.y, 70, blink);
      }
      // вспышки взрывов (кольцевые частицы) освещают площадь
      for (const pt of MR.particles) {
        if (pt.ring) glow(pt.x, pt.y, 190 * (1 - pt.life / pt.max) + 40, Math.min(1, pt.life / pt.max) * 1.1);
      }
      tex.refresh();
    }

    renderMinimap() {
      const g = this.miniG; g.clear();
      const mw = this.mmW, mh = this.mmH;
      const mx = this.scale.width - mw - 14, my = this.scale.height - mh - 14;
      g.fillStyle(0x080a0e, 0.6); g.fillRoundedRect(mx - 4, my - 4, mw + 8, mh + 8, 8);
      // стол / ковёр — цвета из темы карты
      const T = TABLE, MM = TRACK.theme.mini;
      g.fillStyle(MM.top, 1);
      g.fillRect(mx + T.x / WORLD.w * mw, my + T.y / WORLD.h * mh, T.w / WORLD.w * mw, T.h / WORLD.h * mh);
      g.lineStyle(2, MM.rim, 1);
      g.strokeRect(mx + T.x / WORLD.w * mw, my + T.y / WORLD.h * mh, T.w / WORLD.w * mw, T.h / WORLD.h * mh);
      g.lineStyle(Math.max(4, mw * 0.03), 0x3a3f47, 0.9);
      g.beginPath();
      g.moveTo(mx + this.mmPath[0].x, my + this.mmPath[0].y);
      for (let i = 1; i < this.mmPath.length; i++) g.lineTo(mx + this.mmPath[i].x, my + this.mmPath[i].y);
      g.closePath(); g.strokePath();
      // ветка развилки (если карта с веткой)
      if (this.mmPathBr.length > 1) {
        g.lineStyle(Math.max(3, mw * 0.022), 0x555c66, 0.9);
        g.beginPath();
        g.moveTo(mx + this.mmPathBr[0].x, my + this.mmPathBr[0].y);
        for (let i = 1; i < this.mmPathBr.length; i++) g.lineTo(mx + this.mmPathBr[i].x, my + this.mmPathBr[i].y);
        g.strokePath();
      }
      // финиш
      const f = WP[0];
      g.fillStyle(0xffffff, 1); g.fillRect(mx + f.x / WORLD.w * mw - 2, my + f.y / WORLD.h * mh - 2, 4, 4);
      for (const b of MR.boxes) if (b.active) {
        g.fillStyle(0xffd54a, 1);
        g.fillRect(mx + b.x / WORLD.w * mw - 1.5, my + b.y / WORLD.h * mh - 1.5, 3, 3);
      }
      for (const o of OBST) {
        g.fillStyle(0x222222, 0.8);
        g.fillCircle(mx + o.x / WORLD.w * mw, my + o.y / WORLD.h * mh, Math.max(2, o.r / WORLD.w * mw));
      }
      MR.cars.forEach((c, i) => {
        if (c.dead) return;
        const x = mx + c.x / WORLD.w * mw, y = my + c.y / WORLD.h * mh;
        g.fillStyle(hexNum(c.color), 1); g.fillCircle(x, y, i === 0 ? 5 : 3.5);
        if (i === 0) { g.lineStyle(1.5, 0xffffff, 1); g.strokeCircle(x, y, 5); }
      });
    }
  }

  MR.RaceScene = RaceScene;
  // запуск Phaser (после загрузки всех скриптов — см. конец index.html)
  MR.boot = function () {
    MR.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'gamebox',
      backgroundColor: '#20242b',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
      scene: [RaceScene],
    });
  };
}