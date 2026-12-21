/* Сжатие GPS-трека на телефоне (техзадание «Экономная запись GPS-позиционирования», 20.12.2026).
   Вместо каждой точки на сервер уходят события:
   - стоянки: одна запись на стоянку (начало, конец, центр, разброс, погрешность, число точек);
   - опорные точки движения: при смещении на шаг, повороте курса или раз в heartbeatS;
   - сырой трек: все точки пакета одной CSV-строкой, сервер сохраняет её сжатым файлом на Диске.
   Модуль без зависимостей: работает в браузере (window.GpsCompressor) и в node (module.exports) для проверки.
   Время везде в миллисекундах Unix (Date.now()). */
(function (g) {
  const DEFAULTS = {
    warmupS: 15,      // первые секунды после запуска не идут в расчёт: медиана погрешности 7 м, 90% до 39 м (отчёт GPS-данные, 20.12.2026)
    maxAccM: 20,      // точки с погрешностью хуже 20 м в расчёт не идут (таких 1,4%)
    maxSpeedMs: 20,   // шаг быстрее 20 м/с (72 км/ч) для карьерной техники невозможен: это скачок координат
    jumpResetN: 5,    // 5 «скачков» подряд = телефон действительно переместился, считаем от новой точки
    stopRadiusM: 15,  // радиус стоянки
    stopMinS: 30,     // стоянка короче 30 с не пишется отдельной записью
    stopExitN: 3,     // машина уехала, когда 3 точки подряд вне радиуса
    gapS: 300,        // нет точек 5 минут: стоянка закрывается по последней точке, причина "gap"
    corridorM: 10,    // допуск упрощения линии движения: трек отличается от исходного не больше чем на 10 м
    corridorCheckN: 300, // сколько точек буфера проверять (длинные прямые проверяются с шагом)
    heartbeatS: 300,  // в движении точка не реже раза в 5 минут
    stopPtsCap: 1200, // сколько точек стоянки держать для расчёта разброса (дальше прореживание)
  };

  const R_LAT = 110540, R_LNG = 111320;
  function xy(lat0, p) { return [(p.lng - lat0.lng) * R_LNG * Math.cos(lat0.lat * Math.PI / 180), (p.lat - lat0.lat) * R_LAT]; }
  function dist(a, b) { const d = xy(a, b); return Math.hypot(d[0], d[1]); }
  // расстояние от точки q до отрезка a-b, м
  function segDist(a, b, q) {
    const B = xy(a, b), Q = xy(a, q), L2 = B[0] * B[0] + B[1] * B[1];
    let k = L2 ? (Q[0] * B[0] + Q[1] * B[1]) / L2 : 0; k = Math.max(0, Math.min(1, k));
    return Math.hypot(Q[0] - k * B[0], Q[1] - k * B[1]);
  }
  // Сырой трек компактно: первая строка — опорные значения, дальше приращения.
  // t0 — мс Unix; lat/lng — в миллионных долях градуса (0,11 м). Строка: dt_мс,dlat,dlng,acc,speed,flag.
  // Восстановление: накопленная сумма dt, dlat, dlng (пустые координаты, flag 4, пропускаются).
  function rawCsv(raw) {
    if (!raw.length) return "";
    let pt = raw[0][0], pla = null, pln = null;
    const lines = [];
    for (const r of raw) {
      let dla = "", dln = "";
      if (r[1] !== "") {
        const la = Math.round(r[1] * 1e6), ln = Math.round(r[2] * 1e6);
        if (pla === null) { pla = la; pln = ln; lines.head = la + ";lng0=" + ln; }
        dla = la - pla; dln = ln - pln; pla = la; pln = ln;
      }
      lines.push((r[0] - pt) + "," + dla + "," + dln + "," + r[3] + "," + r[4] + "," + r[5]);
      pt = r[0];
    }
    return "gpsraw v2;t0=" + raw[0][0] + ";lat0=" + (lines.head || "") + "\ndt,dlat,dlng,acc,speed,flag\n" + lines.join("\n");
  }

  function r1(v) { return Math.round(v * 10) / 10; }
  function iso(ms) { return new Date(ms).toISOString(); }

  function GpsCompressor(opts, state) {
    this.cfg = Object.assign({}, DEFAULTS, opts || {});
    const s = state || {};
    this.startT = s.startT || null;     // время запуска трекера
    this.lastGood = s.lastGood || null; // последняя принятая точка
    this.jumpN = s.jumpN || 0;
    this.cand = s.cand || [];           // кандидат в стоянку: точки подряд в радиусе
    this.stop = s.stop || null;         // открытая стоянка
    this.exitBuf = s.exitBuf || [];
    this.lastEmit = s.lastEmit || null; // последняя отправленная точка движения
    this.mbuf = s.mbuf || [];
    this.stops = s.stops || [];         // закрытые стоянки, ещё не отправленные
    this.moves = s.moves || [];
    this.raw = s.raw || [];             // [t, lat, lng, acc, speed, flag]
    this.seq = s.seq || 0;
    this._gapResume = !!s._gapResume;
  }

  GpsCompressor.prototype.toJSON = function () {
    return { startT: this.startT, lastGood: this.lastGood, jumpN: this.jumpN, cand: this.cand, stop: this.stop,
      exitBuf: this.exitBuf, lastEmit: this.lastEmit, mbuf: this.mbuf, stops: this.stops,
      moves: this.moves, raw: this.raw, seq: this.seq, _gapResume: this._gapResume };
  };

  // flag в сыром треке: 0 принята, 1 прогрев, 2 погрешность, 3 скачок, 4 нет координат
  GpsCompressor.prototype.add = function (t, lat, lng, acc, speed) {
    const c = this.cfg;
    if (this.startT === null) this.startT = t;
    let flag = 0;
    if (typeof lat !== "number" || typeof lng !== "number" || !isFinite(lat) || !isFinite(lng)) flag = 4;
    else if (t - this.startT < c.warmupS * 1000) flag = 1;
    else if (!(acc >= 0) || acc > c.maxAccM) flag = 2;
    const p = { t: t, lat: lat, lng: lng, acc: Math.round(acc || 0), speed: (typeof speed === "number" && isFinite(speed)) ? r1(speed) : null };
    if (flag === 0 && this.lastGood) {
      const dt = (t - this.lastGood.t) / 1000;
      if (dt > 0 && dt < c.gapS && dist(this.lastGood, p) / dt > c.maxSpeedMs) {
        this.jumpN++;
        if (this.jumpN < c.jumpResetN) flag = 3;
      }
    }
    this.raw.push([t, flag === 4 ? "" : +lat.toFixed(6), flag === 4 ? "" : +lng.toFixed(6), p.acc, p.speed === null ? "" : p.speed, flag]);
    if (flag !== 0) return flag;
    this.jumpN = 0;
    if (this.lastGood && t - this.lastGood.t >= c.gapS * 1000) this._gap();
    this.lastGood = p;
    this._good(p);
    return 0;
  };

  GpsCompressor.prototype._gap = function () {
    if (this.stop) this._closeStop("gap");
    this._flushMove("a");
    this.cand = []; this.exitBuf = [];
    this._gapResume = true;
  };

  GpsCompressor.prototype._good = function (p) {
    const c = this.cfg;
    if (this.stop) {
      const ctr = this._center(this.stop);
      if (dist(ctr, p) <= c.stopRadiusM) {
        this.exitBuf = [];
        this._stopAdd(this.stop, p);
        return;
      }
      this.exitBuf.push(p);
      if (this.exitBuf.length < c.stopExitN) return;
      const buf = this.exitBuf; this.exitBuf = [];
      this._closeStop("move");
      this._move(buf[0], "d");
      for (let i = 1; i < buf.length; i++) this._move(buf[i]);
      this._candAdd(buf[buf.length - 1]);
      return;
    }
    if (this._gapResume) { this._gapResume = false; this._move(p, "r"); }
    else this._move(p);
    this._candAdd(p);
  };

  GpsCompressor.prototype._candAdd = function (p) {
    const c = this.cfg;
    if (!this.cand.length) { this.cand = [p]; return; }
    let la = 0, ln = 0;
    for (const q of this.cand) { la += q.lat; ln += q.lng; }
    const ctr = { lat: la / this.cand.length, lng: ln / this.cand.length };
    if (dist(ctr, p) > c.stopRadiusM) { this.cand = [p]; return; }
    this.cand.push(p);
    if (p.t - this.cand[0].t >= c.stopMinS * 1000) {
      const st = { id: "", start: this.cand[0].t, lastIn: this.cand[0].t, sLat: 0, sLng: 0, n: 0, pts: [], stride: 1, k: 0, acc: {} };
      for (const q of this.cand) this._stopAdd(st, q);
      // точка прибытия = первая точка стоянки; буфер движения внутри радиуса стоянки не нужен
      if (!this.lastEmit || this.lastEmit.t < this.cand[0].t) this._emit(this.cand[0], "a");
      this.mbuf = [];
      this.stop = st; this.cand = [];
    } else if (this.cand.length > 4000) {
      this.cand = this.cand.slice(-2000);
    }
  };

  GpsCompressor.prototype._center = function (st) { return { lat: st.sLat / st.n, lng: st.sLng / st.n }; };

  GpsCompressor.prototype._stopAdd = function (st, p) {
    st.sLat += p.lat; st.sLng += p.lng; st.n++;
    st.lastIn = p.t;
    st.acc[p.acc] = (st.acc[p.acc] || 0) + 1;
    st.k++;
    if (st.k % st.stride === 0) st.pts.push([p.lat, p.lng]);
    if (st.pts.length > this.cfg.stopPtsCap) { st.pts = st.pts.filter((_, i) => i % 2 === 0); st.stride *= 2; }
  };

  GpsCompressor.prototype._closeStop = function (reason) {
    const st = this.stop; this.stop = null;
    if (!st) return;
    const ctr = this._center(st);
    const ds = st.pts.map(q => dist(ctr, { lat: q[0], lng: q[1] })).sort((a, b) => a - b);
    const r95 = ds.length ? ds[Math.min(ds.length - 1, Math.floor(0.95 * (ds.length - 1) + 0.5))] : 0;
    const accKeys = Object.keys(st.acc).map(Number).sort((a, b) => a - b);
    let half = st.n / 2, cum = 0, accMed = 0;
    for (const a of accKeys) { cum += st.acc[a]; if (cum >= half) { accMed = a; break; } }
    this.stops.push({
      start: iso(st.start), end: iso(st.lastIn), durS: Math.round((st.lastIn - st.start) / 1000),
      lat: +ctr.lat.toFixed(6), lng: +ctr.lng.toFixed(6), r95M: r1(r95), accMedM: accMed, nPts: st.n, endReason: reason,
    });
  };

  // Точки движения: упрощение линии «на лету» с допуском corridorM. Пока все точки после последней
  // отправленной лежат не дальше corridorM от прямой «последняя отправленная — текущая», ничего не пишем.
  // Как только какая-то отклонилась, пишем предыдущую точку (это поворот). Прямой участок = две точки.
  // Плюс точка не реже heartbeatS, чтобы было видно, что машина на связи.
  GpsCompressor.prototype._move = function (p, forceKind) {
    const c = this.cfg;
    const le = this.lastEmit;
    if (forceKind || !le) { this._emit(p, forceKind || "s"); return; }
    const buf = this.mbuf || (this.mbuf = []);
    if (p.t - le.t >= c.heartbeatS * 1000) { this._emit(p, "h"); return; }
    let bad = false;
    const step = Math.max(1, Math.ceil(buf.length / c.corridorCheckN));
    for (let i = 0; i < buf.length && !bad; i += step) if (segDist(le, p, buf[i]) > c.corridorM) bad = true;
    if (bad && buf.length) {
      const prev = buf[buf.length - 1];
      this._emit(prev, "t");
      this.mbuf = [p];
      return;
    }
    buf.push(p);
  };

  GpsCompressor.prototype._emit = function (p, kind) {
    this.moves.push({ t: iso(p.t), lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), acc: p.acc, speed: p.speed === null ? "" : p.speed, kind: kind });
    this.lastEmit = { t: p.t, lat: p.lat, lng: p.lng };
    this.mbuf = [];
  };

  // Конец участка движения (машина встала или пакет закрывается): последняя точка буфера пишется,
  // чтобы линия доходила до места остановки.
  GpsCompressor.prototype._flushMove = function (kind) {
    const buf = this.mbuf;
    if (buf && buf.length) this._emit(buf[buf.length - 1], kind || "a");
    this.mbuf = [];
  };

  // Забрать готовое к отправке. final = конец смены: открытая стоянка закрывается с причиной "shift".
  // Возвращает null, если отправлять нечего.
  GpsCompressor.prototype.takeBatch = function (final) {
    if (final) { this._flushMove("a"); if (this.stop) this._closeStop("shift"); }
    if (!this.raw.length && !this.stops.length && !this.moves.length) return null;
    const raw = this.raw;
    const firstT = raw.length ? raw[0][0] : Date.now();
    const lastT = raw.length ? raw[raw.length - 1][0] : firstT;
    const csv = rawCsv(raw);
    const out = { stops: this.stops, moves: this.moves, raw: csv, nRaw: raw.length, firstT: iso(firstT), lastT: iso(lastT) };
    this.stops = []; this.moves = []; this.raw = [];
    this.seq++;
    if (final) { this.cand = []; this.exitBuf = []; this.lastEmit = null; this.mbuf = []; this.lastGood = null; this.startT = null; }
    return out;
  };

  GpsCompressor.DEFAULTS = DEFAULTS;
  GpsCompressor.dist = dist;
  if (typeof module !== "undefined" && module.exports) module.exports = GpsCompressor;
  else g.GpsCompressor = GpsCompressor;
})(typeof self !== "undefined" ? self : this);
