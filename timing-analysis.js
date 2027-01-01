/* Анализ обучения — хронометраж погрузки.
   Раздел «Хронометраж» во вкладке «Анализ обучения» (training.html).
   Полный список всех, у кого есть замеры; галочкой оператор добавляется в диаграмму.
   Замер = все самосвалы одного оператора за один день. По каждому выбранному:
   первый и последний замер (если замеров два и больше) или один столбик.
   Данные: getTimingRecordsList (уже есть на сервере), серверная часть не меняется. */
(function () {
  // better: "down" — лучше, когда меньше (время), "up" — когда больше
  const METRICS = [
    { key: "cycle", name: "Средний цикл ковша", unit: "с", better: "down" },
    { key: "load", name: "Время погрузки самосвала", unit: "с", better: "down" },
    { key: "buckets", name: "Ковшей на самосвал", unit: "", better: "" },
    { key: "fill", name: "Наполнение ковша", unit: "%", better: "up" },
    { key: "trucks", name: "Самосвалов в замере", unit: "", better: "" },
  ];
  const C_FIRST = "#A8A294", C_LAST = "#2FA875", C_GOOD = "#2FA875", C_BAD = "#E5484D", C_NEUTRAL = "#7A7568";
  const S = { loaded: false, loading: false, sessions: [], people: [], selected: {}, root: null };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function num(v) {
    if (v === "" || v === null || v === undefined || v === "-") return null;
    const n = Number(String(v).replace(",", ".").replace("%", "").trim());
    return isNaN(n) ? null : n;
  }
  function round1(n) { return Math.round(n * 10) / 10; }
  function fmt(n) { return n === null || n === undefined ? "—" : String(round1(n)).replace(".", ","); }
  function fmtD(n) { return (n > 0 ? "+" : "") + fmt(n); }
  function ts(d) {
    const m = String(d || "").match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : 0;
  }
  function shortName(full) {
    const p = String(full || "").trim().split(/\s+/);
    if (p.length < 2) return p[0] || "";
    return p[0] + " " + p.slice(1, 3).map(x => x.charAt(0).toUpperCase() + ".").join("");
  }
  function isDrill(g) { return (String(g.equipmentType || "") + " " + String(g.position || "")).toLowerCase().indexOf("буров") >= 0; }
  // Та же классификация, что в рейтинге по хронометражу на сервере (classifyExcavatorSize)
  function sizeClass(g) {
    if (isDrill(g)) return "Буровые установки";
    const m = String(g.equipmentModel || "").toLowerCase();
    if (m.indexOf("470") >= 0) return "Маленький (ZX470)";
    if (m.indexOf("1200") >= 0 || m.indexOf("870") >= 0) return "Большой (EX1200/EX-870)";
    return "Класс не определён";
  }
  function avg(arr) { const a = arr.filter(v => v !== null); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }
  function $(id) { return document.getElementById(id); }

  function toSession(g) {
    const r = g.records || [];
    return {
      empId: String(g.empId || "").trim(), empName: String(g.empName || "").trim(), position: g.position || "",
      date: g.date, site: g.site || "", equipmentType: g.equipmentType || "", equipmentModel: g.equipmentModel || "",
      cls: sizeClass(g),
      cycle: avg(r.map(x => num(x.cycleTimeSec))),
      load: avg(r.map(x => num(x.totalLoadTimeSec))),
      buckets: avg(r.map(x => num(x.bucketCount))),
      fill: avg(r.map(x => num(x.bucketFillPercent))),
      trucks: r.length,
    };
  }
  function key(s) { return s.empId ? "id:" + s.empId : "nm:" + s.empName.toLowerCase().replace(/\s+/g, " "); }
  function buildPeople(sessions) {
    const map = {};
    sessions.forEach(s => { const k = key(s); (map[k] = map[k] || { key: k, list: [] }).list.push(s); });
    return Object.values(map).map(p => {
      p.list.sort((a, b) => ts(a.date) - ts(b.date));
      const last = p.list[p.list.length - 1];
      p.name = last.empName; p.position = last.position; p.site = last.site;
      return p;
    }).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }
  function sessOf(p, cls) { return cls && cls !== "all" ? p.list.filter(s => s.cls === cls) : p.list; }
  function firstLast(p, cls, m) {
    const l = sessOf(p, cls).filter(s => s[m] !== null && s[m] !== undefined);
    if (!l.length) return null;
    const f = l[0], la = l[l.length - 1];
    return { first: f, last: la, a: f[m], b: la[m], count: l.length };
  }
  function deltaColor(d, better) {
    if (!d || !better) return C_NEUTRAL;
    return (better === "down" ? d < 0 : d > 0) ? C_GOOD : C_BAD;
  }
  // Выбранные показатели (галочки). Ничего не отмечено — берём цикл ковша.
  function metrics() {
    const sel = METRICS.filter(m => { const cb = $("taM_" + m.key); return cb && cb.checked; });
    return sel.length ? sel : [METRICS[0]];
  }
  const MCOL = { cycle: "#2B6CB0", load: "#E8940C", buckets: "#7C3AED", fill: "#2FA875", trucks: "#7A7568" };

  function layout() {
    const classes = Array.from(new Set(S.sessions.map(s => s.cls)));
    S.root.innerHTML = `
      <div class="hint" style="margin-bottom:10px">Все, у кого есть хронометраж погрузки. Замер — все самосвалы оператора за один день, значения усреднены. В списке все замеры каждого по датам по выбранному показателю. Отметьте операторов, которых нужно показать на диаграмме: по каждому — первый и последний замер. Сравнивать честно внутри одного класса экскаватора, буровые установки считаются отдельно.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <input type="text" id="taSearch" placeholder="Найти по фамилии..." style="flex:1 1 200px;max-width:280px">
        <select id="taSite" style="max-width:160px">
          <option value="all">Оба участка</option><option value="Алмалы">Алмалы</option><option value="Ашыктас">Ашыктас</option>
        </select>
        <select id="taClass" style="max-width:240px">
          <option value="all">Все классы техники</option>
          ${classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
        </select>
        <select id="taOnly2" style="max-width:220px">
          <option value="0">Все замеренные</option><option value="1">Только с 2 замерами и больше</option>
        </select>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center">
        <button type="button" class="btn-ghost" id="taAll" style="padding:6px 12px;font-size:12px">Отметить всех в списке</button>
        <button type="button" class="btn-ghost" id="taNone" style="padding:6px 12px;font-size:12px">Снять все отметки</button>
        <span id="taCount" style="font-size:12px;color:var(--gray)"></span>
      </div>
      <div id="taList" style="max-height:380px;overflow:auto;border:1px solid var(--border);border-radius:10px;background:#fff"></div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:16px 0 8px">
        <div style="font-size:14px;font-weight:800;color:var(--navy)">Сравнительная диаграмма</div>
        <span style="font-size:12px;color:var(--gray)">Показатели:</span>
        ${METRICS.map((m, i) => `<label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--navy);white-space:nowrap"><input type="checkbox" id="taM_${m.key}"${i === 0 ? " checked" : ""}>${m.name}${m.unit ? ", " + m.unit : ""}</label>`).join("")}
        <button type="button" class="btn-ghost" id="taPng" style="padding:6px 12px;font-size:12px">Скачать картинку</button>
        <button type="button" class="btn-ghost" id="taPrint" style="padding:6px 12px;font-size:12px">Печать</button>
      </div>
      <div id="taChartCard" style="border:1px solid var(--border);border-radius:12px;padding:12px 14px;background:#fff"></div>`;
    $("taSearch").addEventListener("input", renderList);
    ["taSite", "taClass", "taOnly2"].concat(METRICS.map(m => "taM_" + m.key)).forEach(id => $(id).addEventListener("change", () => { renderList(); renderChart(); }));
    $("taAll").addEventListener("click", () => { visible().forEach(p => { S.selected[p.key] = true; }); renderList(); renderChart(); });
    $("taNone").addEventListener("click", () => { S.selected = {}; renderList(); renderChart(); });
    $("taPng").addEventListener("click", downloadPng);
    $("taPrint").addEventListener("click", printChart);
    $("taList").addEventListener("change", ev => {
      const cb = ev.target;
      if (!cb || !cb.dataset || !cb.dataset.k) return;
      if (cb.checked) S.selected[cb.dataset.k] = true; else delete S.selected[cb.dataset.k];
      renderChart(); updateCount();
    });
  }

  function visible() {
    const q = String($("taSearch").value || "").trim().toLowerCase();
    const site = $("taSite").value, cls = $("taClass").value, only2 = $("taOnly2").value === "1";
    return S.people.filter(p => {
      if (q && p.name.toLowerCase().indexOf(q) < 0) return false;
      if (site !== "all" && p.site !== site) return false;
      const l = sessOf(p, cls);
      if (!l.length) return false;
      if (only2 && l.length < 2) return false;
      return true;
    });
  }
  function updateCount() {
    $("taCount").textContent = `В списке: ${visible().length}. Выбрано для диаграммы: ${Object.keys(S.selected).length}.`;
  }

  function renderList() {
    const cls = $("taClass").value, ms = metrics();
    const rows = visible();
    const th = t => `<th style="text-align:left;padding:7px 8px;font-size:11px;color:var(--gray);font-weight:700;border-bottom:1px solid var(--border);position:sticky;top:0;background:#fff">${t}</th>`;
    const td = (t, st) => `<td style="padding:6px 8px;font-size:12px;border-bottom:1px solid var(--border);vertical-align:top;${st || ""}">${t}</td>`;
    const unit = m => m.unit ? " " + m.unit : "";
    $("taList").innerHTML = rows.length ? `
      <table style="width:100%;border-collapse:collapse">
        <thead><tr>${th("")}${th("Оператор")}${th("Техника")}${th("Замеры по датам" + (ms.length > 1 ? ": " + ms.map(m => m.name.toLowerCase()).join(" / ") : ""))}${th("Изменение")}</tr></thead>
        <tbody>${rows.map(p => {
          const l = sessOf(p, cls);
          const lastS = l[l.length - 1];
          const dates = l.map(x => `<span style="display:inline-block;white-space:nowrap;margin:1px 10px 1px 0" title="${esc(x.equipmentModel)}, самосвалов ${x.trucks}"><span style="color:var(--gray)">${esc(x.date)}</span> <b>${ms.map(m => fmt(x[m.key]) + unit(m)).join(" / ")}</b></span>`).join("") || "—";
          const deltas = ms.map(m => {
            const fl = firstLast(p, cls, m.key);
            if (!fl || fl.count < 2) return "";
            const d = round1(fl.b - fl.a);
            const label = ms.length > 1 ? `<span style="color:var(--gray);font-weight:400">${esc(m.name)}:</span> ` : "";
            return `<div style="white-space:nowrap">${label}${d === 0 ? `<span style="color:var(--gray)">0</span>` : `<b style="color:${deltaColor(d, m.better)}">${fmtD(d)}${unit(m)}</b>`}</div>`;
          }).join("");
          return `<tr>${td(`<input type="checkbox" data-k="${esc(p.key)}" ${S.selected[p.key] ? "checked" : ""}>`, "width:28px")}
            ${td(`<b>${esc(p.name)}</b><div style="font-size:11px;color:var(--gray)">${esc(p.site)}</div>`)}
            ${td(`${esc(lastS.equipmentModel)}<div style="font-size:11px;color:var(--gray)">${esc(lastS.cls)}</div>`)}
            ${td(dates)}${td(deltas)}</tr>`;
        }).join("")}</tbody></table>` : `<div style="padding:14px;font-size:12px;color:var(--gray)">Никого не найдено.</div>`;
    updateCount();
  }

  function niceMax(v) {
    if (v <= 0) return 1;
    const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const s of steps) { if (s * p >= v) return s * p; }
    return 10 * p;
  }

  // Все отмеченные показатели в одной диаграмме: у каждого оператора группа столбиков, цвет — показатель.
  // Если у всех показателей одна единица (например, цикл и погрузка — секунды), шкала общая.
  // Если единицы разные (секунды, проценты, штуки), высота столбика считается внутри своего
  // показателя (от его максимума), общей оси нет — над каждым столбиком его значение.
  // При двух замерах и больше: светлый столбик — первый замер, насыщенный — последний.
  function tint(hex) {
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const mix = c => Math.round(c + (255 - c) * 0.55);
    return "#" + [mix(r), mix(g), mix(b)].map(c => c.toString(16).padStart(2, "0")).join("");
  }
  function renderChart() {
    const card = $("taChartCard");
    const cls = $("taClass").value, site = $("taSite").value, ms = metrics();
    const people = S.people.filter(p => S.selected[p.key] && sessOf(p, cls).length);
    const sub = [site === "all" ? "Алмалы и Ашыктас" : site, cls === "all" ? "все классы техники" : cls].join(" · ");
    const head = `<div style="font-size:14px;font-weight:800;color:var(--navy)">Хронометраж погрузки</div>
      <div style="font-size:11px;color:var(--gray)">${esc(sub)}. Значения по замеру — среднее по всем самосвалам за день.</div>`;
    if (!people.length) {
      card.innerHTML = head + `<div style="padding:18px 0;font-size:12px;color:var(--gray)">Отметьте операторов в списке выше — они появятся здесь.</div>`;
      return;
    }
    const rows = people.map(p => ({ p, v: ms.map(m => firstLast(p, cls, m.key)) }));
    const anyTwo = rows.some(r => r.v.some(fl => fl && fl.count > 1));
    const units = Array.from(new Set(ms.map(m => m.unit)));
    const common = units.length === 1;
    const maxOf = m => Math.max(0, ...rows.map(r => { const fl = r.v[ms.indexOf(m)]; return fl ? Math.max(fl.a, fl.b) : 0; }));
    const topCommon = niceMax(Math.max(...ms.map(maxOf)) * 1.12);
    const topBy = {}; ms.forEach(m => { topBy[m.key] = (maxOf(m) || 1) * 1.15; });

    // ширина: на оператора — столбики всех показателей (по одному или по два)
    const perMetric = anyTwo ? 2 : 1;
    const bw = ms.length * perMetric > 6 ? 14 : 20;
    const groupW = ms.length * (perMetric * bw + (perMetric - 1) * 2) + (ms.length - 1) * 6 + 26;
    const L = common ? 40 : 10, R = 8, T = 22, B = 56, H = 264;
    const W = Math.max(560, L + R + rows.length * Math.max(groupW, 84));
    const gw = (W - L - R) / rows.length;
    const y = (v, m) => T + (1 - v / (common ? topCommon : topBy[m.key])) * (H - T - B);
    const y0 = T + (H - T - B);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W > 900 ? W : "100%"}" style="display:block;${W > 900 ? "" : "max-width:" + W + "px"}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Хронометраж погрузки">`;
    if (common) {
      for (let i = 1; i <= 4; i++) {
        const v = topCommon * i / 4, yy = T + (1 - i / 4) * (H - T - B);
        s += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#EEEBE4"/>`;
        s += `<text x="${L - 6}" y="${yy + 4}" font-size="10" fill="#9A958A" text-anchor="end">${fmt(v)}</text>`;
      }
    }
    s += `<line x1="${L}" x2="${W - R}" y1="${y0}" y2="${y0}" stroke="#CFCAC0"/>`;
    const fs = bw < 18 ? 9 : 10;
    rows.forEach((r, i) => {
      const cx = L + i * gw + gw / 2;
      let x = cx - (groupW - 26) / 2;
      ms.forEach((m, mi) => {
        const fl = r.v[mi];
        const unit = m.unit ? " " + m.unit : "";
        if (!fl) { x += perMetric * bw + (perMetric - 1) * 2 + 6; return; }
        const bars = fl.count > 1 ? [[fl.a, tint(MCOL[m.key]), fl.first], [fl.b, MCOL[m.key], fl.last]] : [[fl.b, MCOL[m.key], fl.last]];
        if (anyTwo && fl.count === 1) x += bw + 2; // одиночный столбик ставим на место «последнего»
        bars.forEach(([v, col, se]) => {
          s += `<rect x="${x}" y="${y(v, m)}" width="${bw}" height="${y0 - y(v, m)}" rx="2" fill="${col}"><title>${esc(r.p.name)} — ${esc(m.name)}: ${fmt(v)}${unit}, ${esc(se.date)}, ${esc(se.equipmentModel)}</title></rect>`;
          s += `<text x="${x + bw / 2}" y="${y(v, m) - 3}" font-size="${fs}" font-weight="700" fill="#1C1B19" text-anchor="middle">${fmt(v)}</text>`;
          x += bw + 2;
        });
        x += 4;
      });
      const nm = shortName(r.p.name).split(" ");
      const one = r.v.every(fl => !fl || fl.count < 2);
      s += `<text x="${cx}" y="${H - B + 16}" font-size="11" fill="#1C1B19" text-anchor="middle">${esc(nm[0] || "")}</text>`;
      s += `<text x="${cx}" y="${H - B + 30}" font-size="10.5" fill="#7A7568" text-anchor="middle">${esc(nm.slice(1).join(" "))}${anyTwo && one ? " (1 зам.)" : ""}</text>`;
      // даты замеров/оценок под фамилией: первая → последняя (или одна дата)
      const fls = r.v.filter(Boolean);
      if (fls.length) {
        const dF = fls.map(fl => fl.first.date).sort((a, b) => ts(a) - ts(b))[0];
        const dL = fls.map(fl => fl.last.date).sort((a, b) => ts(b) - ts(a))[0];
        const sd = d => String(d || "").replace(/^(\d{2})\.(\d{2})\.\d{2}(\d{2})$/, "$1.$2.$3");
        s += `<text x="${cx}" y="${H - B + 44}" font-size="10" fill="#7A7568" text-anchor="middle">${esc(dF === dL ? sd(dL) : sd(dF) + " → " + sd(dL))}</text>`;
      }
    });
    s += `</svg>`;

    const legend = `<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:11px;color:var(--navy);margin:6px 0 2px">` +
      ms.map(m => `<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:10px;height:10px;border-radius:2px;background:${MCOL[m.key]};display:inline-block"></span>${esc(m.name)}${m.unit ? ", " + m.unit : ""}${m.better === "down" ? " (меньше — лучше)" : m.better === "up" ? " (больше — лучше)" : ""}</span>`).join("") + `</div>` +
      (anyTwo ? `<div style="font-size:11px;color:var(--gray)">Светлый столбик — первый замер, насыщенный — последний.</div>` : "") +
      (common ? "" : `<div style="font-size:11px;color:var(--gray)">У показателей разные единицы, поэтому высота столбика сравнивается только внутри своего цвета. Точное значение — над столбиком.</div>`);

    // Резюме: короткий текст по отмеченным показателям из тех же цифр, что на диаграмме
    const sn = p => shortName(p.name);
    const nPairs = rows.filter(r => r.v.some(fl => fl && fl.count > 1)).length;
    const lines = [`Выбрано операторов: ${rows.length}${nPairs ? `, с повторным замером: ${nPairs}` : ", повторных замеров нет — сравнение между операторами"}.`];
    ms.forEach(m => {
      const mi = ms.indexOf(m), unit = m.unit ? " " + m.unit : "";
      const items = rows.map(r => ({ p: r.p, fl: r.v[mi] })).filter(it => it.fl);
      if (!items.length) return;
      const pairs = items.filter(it => it.fl.count > 1);
      const good = d => m.better === "down" ? d < 0 : m.better === "up" ? d > 0 : false;
      const bad = d => m.better === "down" ? d > 0 : m.better === "up" ? d < 0 : false;
      let t = `<b>${esc(m.name)}.</b> `;
      if (pairs.length) {
        const avgA = avg(pairs.map(it => it.fl.a)), avgB = avg(pairs.map(it => it.fl.b));
        const d = round1(avgB - avgA);
        t += `В среднем ${fmt(avgA)} → ${fmt(avgB)}${unit} (<span style="color:${deltaColor(d, m.better)};font-weight:700">${d === 0 ? "0" : fmtD(d)}</span>).`;
        if (m.better) {
          const g = pairs.filter(it => good(it.fl.b - it.fl.a)), w = pairs.filter(it => bad(it.fl.b - it.fl.a));
          t += ` Улучшили ${g.length} из ${pairs.length}` + (w.length ? `, ухудшили ${w.length}: ${w.map(it => esc(sn(it.p))).join(", ")}` : "") + ".";
          const best = g.slice().sort((a, b) => Math.abs(b.fl.b - b.fl.a) - Math.abs(a.fl.b - a.fl.a))[0];
          if (best) t += ` Лучший прогресс — ${esc(sn(best.p))} (${fmtD(round1(best.fl.b - best.fl.a))}${unit}).`;
        }
      } else {
        t += `Среднее ${fmt(avg(items.map(it => it.fl.b)))}${unit}.`;
      }
      if (items.length > 1) {
        const sorted = items.slice().sort((a, b) => a.fl.b - b.fl.b); // по возрастанию
        const lo = sorted[0], hi = sorted[sorted.length - 1];
        if (lo.fl.b !== hi.fl.b) {
          if (m.better === "down") t += ` Лучший результат — ${esc(sn(lo.p))} (${fmt(lo.fl.b)}${unit}), худший — ${esc(sn(hi.p))} (${fmt(hi.fl.b)}${unit}).`;
          else if (m.better === "up") t += ` Лучший результат — ${esc(sn(hi.p))} (${fmt(hi.fl.b)}${unit}), худший — ${esc(sn(lo.p))} (${fmt(lo.fl.b)}${unit}).`;
          else t += ` Разброс от ${fmt(lo.fl.b)} (${esc(sn(lo.p))}) до ${fmt(hi.fl.b)} (${esc(sn(hi.p))}).`;
        }
      }
      lines.push(t);
    });
    const summary = `<div style="margin-top:8px;padding:8px 10px;background:#F7F5F0;border-radius:8px">
      <div style="font-size:12px;font-weight:800;color:var(--navy);margin-bottom:2px">Резюме</div>
      ${lines.map(l => `<div>${l}</div>`).join("")}</div>`;
    const classes = Array.from(new Set(people.map(p => { const l = sessOf(p, cls); return l[l.length - 1].cls; })));
    const mix = classes.length > 1 ? `<div style="font-size:11px;color:${C_BAD};margin-top:6px">На диаграмме разные классы техники (${esc(classes.join(", "))}) — сравнение между ними нечестное.</div>` : "";
    card.innerHTML = head + legend + `<div style="overflow-x:auto">${s}</div>` +
      `<div style="font-size:12px;color:var(--navy);line-height:1.6">${summary}</div>` + mix;
  }

  async function downloadPng() {
    if (typeof html2canvas !== "function") { alert("Не загрузилась библиотека для картинки — обновите страницу."); return; }
    try {
      const canvas = await html2canvas($("taChartCard"), { backgroundColor: "#ffffff", scale: 2 });
      const a = document.createElement("a"), d = new Date();
      a.download = `Хронометраж ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
    } catch (e) { alert("Не удалось сделать картинку: " + e.message); }
  }
  function printChart() {
    const w = window.open("", "_blank");
    if (!w) { alert("Браузер не дал открыть окно печати — разрешите всплывающие окна."); return; }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Хронометраж погрузки</title>
      <style>body{font-family:Arial,sans-serif;margin:16mm;color:#1C1B19} :root{--navy:#1C1B19;--gray:#7A7568;--border:#E4E0D6}</style></head>
      <body>${$("taChartCard").innerHTML}</body></html>`);
    w.document.close(); w.focus();
    setTimeout(() => w.print(), 300);
  }

  async function open(rootId, fetchList) {
    S.root = $(rootId);
    if (!S.root || S.loading || S.loaded) return;
    S.loading = true;
    S.root.innerHTML = `<div class="empty"><div class="empty-icon">⏳</div>Загружаю хронометраж...</div>`;
    try {
      const val = await fetchList();
      const groups = (val && val.ok && Array.isArray(val.groups)) ? val.groups : [];
      S.sessions = groups.map(toSession);
      S.people = buildPeople(S.sessions);
      S.loaded = true;
      layout(); renderList(); renderChart();
    } catch (e) {
      S.root.innerHTML = `<div class="empty">Не удалось загрузить хронометраж: ${esc(e.message)}. <button type="button" class="btn-ghost" id="taRetry">Повторить</button></div>`;
      const b = $("taRetry"); if (b) b.addEventListener("click", () => open(rootId, fetchList));
    } finally { S.loading = false; }
  }
  function reset() { S.loaded = false; }
  function select(keys) { (keys || []).forEach(k => { S.selected[k] = true; }); if (S.loaded) { renderList(); renderChart(); } }

  window.TimingAnalysis = { open, reset, select };
})();
