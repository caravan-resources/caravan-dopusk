/* Анализ обучения: сравнительная диаграмма по оценкам работы.
   Вкладка «Анализ обучения» в training.html.
   Полный список всех, кто прошёл оценку (с фильтрами), галочкой сотрудник
   добавляется в диаграмму. Диаграмма столбиками: первая и последняя оценка
   каждого выбранного, над столбиком балл, сверху изменение.
   Данные: getEvaluationsList (уже есть на сервере), серверная часть не меняется. */
(function () {
  const SECTIONS = [
    { key: "overallAvg", name: "Средний балл" },
    { key: "block1Score", name: "Обязанности" },
    { key: "block2Score", name: "Техническое состояние" },
    { key: "block3Score", name: "Эксплуатация" },
  ];
  const C_FIRST = "#A8A294", C_LAST = "#2FA875", C_UP = "#2FA875", C_DOWN = "#E5484D";
  const S = { loaded: false, loading: false, evals: [], people: [], selected: {}, fetch: null, root: null };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function num(v) {
    if (v === "" || v === null || v === undefined || v === "-") return null;
    const n = Number(String(v).replace(",", "."));
    return isNaN(n) ? null : n;
  }
  function fmt(n) { return n === null ? "—" : String(Math.round(n * 100) / 100).replace(".", ","); }
  function fmtD(n) { return (n > 0 ? "+" : "") + fmt(n); }
  function ts(d) {
    const m = String(d || "").match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : 0;
  }
  function idNum(e) { const m = String(e.evalId || "").match(/(\d+)/); return m ? Number(m[1]) : 0; }
  function shortName(full) {
    const p = String(full || "").trim().split(/\s+/);
    if (p.length < 2) return p[0] || "";
    return p[0] + " " + p.slice(1, 3).map(x => x.charAt(0).toUpperCase() + ".").join("");
  }
  function key(e) {
    const id = String(e.empId || "").trim();
    return id ? "id:" + id : "nm:" + String(e.empName || "").trim().toLowerCase().replace(/\s+/g, " ");
  }
  function $(id) { return document.getElementById(id); }

  function buildPeople(evals) {
    const map = {};
    evals.forEach(e => {
      const k = key(e);
      (map[k] = map[k] || { key: k, list: [] }).list.push(e);
    });
    return Object.values(map).map(p => {
      p.list.sort((a, b) => (ts(a.date) - ts(b.date)) || (idNum(a) - idNum(b)));
      const last = p.list[p.list.length - 1];
      p.name = String(last.empName || "").trim();
      p.position = last.position || "";
      p.site = last.site || "";
      p.types = Array.from(new Set(p.list.map(e => e.equipmentType).filter(Boolean)));
      return p;
    }).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  // Оценки человека с учётом фильтра по типу техники
  function evalsOf(p, type) {
    return type && type !== "all" ? p.list.filter(e => e.equipmentType === type) : p.list;
  }
  function firstLast(p, type, secKey) {
    const l = evalsOf(p, type).filter(e => num(e[secKey]) !== null);
    if (!l.length) return null;
    const f = l[0], la = l[l.length - 1];
    return { first: f, last: la, a: num(f[secKey]), b: num(la[secKey]), count: l.length };
  }

  function layout() {
    const types = Array.from(new Set(S.evals.map(e => e.equipmentType).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ru"));
    S.root.innerHTML = `
      <div class="hint" style="margin-bottom:10px">Все, кто прошёл оценку работы. Отметьте галочкой сотрудников, которых нужно показать на диаграмме: по каждому — первая и последняя оценка и изменение между ними.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <input type="text" id="eaSearch" placeholder="Найти по фамилии..." style="flex:1 1 200px;max-width:280px">
        <select id="eaSite" style="max-width:160px">
          <option value="all">Оба участка</option><option value="Алмалы">Алмалы</option><option value="Ашыктас">Ашыктас</option>
        </select>
        <select id="eaType" style="max-width:220px">
          <option value="all">Все типы техники</option>
          ${types.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join("")}
        </select>
        <select id="eaOnly2" style="max-width:220px">
          <option value="0">Все оценённые</option><option value="1">Только с 2 оценками и больше</option>
        </select>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center">
        <button type="button" class="btn-ghost" id="eaAll" style="padding:6px 12px;font-size:12px">Отметить всех в списке</button>
        <button type="button" class="btn-ghost" id="eaNone" style="padding:6px 12px;font-size:12px">Снять все отметки</button>
        <span id="eaCount" style="font-size:12px;color:var(--gray)"></span>
      </div>
      <div id="eaList" style="max-height:380px;overflow:auto;border:1px solid var(--border);border-radius:10px;background:#fff"></div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:16px 0 8px">
        <div style="font-size:14px;font-weight:800;color:var(--navy)">Сравнительная диаграмма</div>
        <select id="eaSection" style="max-width:220px">
          ${SECTIONS.map(s => `<option value="${s.key}"${s.key === "block3Score" ? " selected" : ""}>${s.name}</option>`).join("")}
        </select>
        <button type="button" class="btn-ghost" id="eaPng" style="padding:6px 12px;font-size:12px">Скачать картинку</button>
        <button type="button" class="btn-ghost" id="eaPrint" style="padding:6px 12px;font-size:12px">Печать</button>
      </div>
      <div id="eaChartCard" style="border:1px solid var(--border);border-radius:12px;padding:12px 14px;background:#fff"></div>`;
    ["eaSearch"].forEach(id => $(id).addEventListener("input", renderList));
    ["eaSite", "eaType", "eaOnly2"].forEach(id => $(id).addEventListener("change", () => { renderList(); renderChart(); }));
    $("eaSection").addEventListener("change", () => { renderList(); renderChart(); });
    $("eaAll").addEventListener("click", () => { visible().forEach(p => { S.selected[p.key] = true; }); renderList(); renderChart(); });
    $("eaNone").addEventListener("click", () => { S.selected = {}; renderList(); renderChart(); });
    $("eaPng").addEventListener("click", downloadPng);
    $("eaPrint").addEventListener("click", printChart);
    $("eaList").addEventListener("change", ev => {
      const cb = ev.target;
      if (!cb || !cb.dataset || !cb.dataset.k) return;
      if (cb.checked) S.selected[cb.dataset.k] = true; else delete S.selected[cb.dataset.k];
      renderChart(); updateCount();
    });
  }

  function visible() {
    const q = String($("eaSearch").value || "").trim().toLowerCase();
    const site = $("eaSite").value, type = $("eaType").value, only2 = $("eaOnly2").value === "1";
    return S.people.filter(p => {
      if (q && p.name.toLowerCase().indexOf(q) < 0) return false;
      if (site !== "all" && p.site !== site) return false;
      const l = evalsOf(p, type);
      if (!l.length) return false;
      if (only2 && l.length < 2) return false;
      return true;
    });
  }

  function updateCount() {
    const n = Object.keys(S.selected).length;
    $("eaCount").textContent = `В списке: ${visible().length}. Выбрано для диаграммы: ${n}.`;
  }

  function renderList() {
    const type = $("eaType").value, sec = $("eaSection").value;
    const rows = visible();
    const th = s => `<th style="text-align:left;padding:7px 8px;font-size:11px;color:var(--gray);font-weight:700;border-bottom:1px solid var(--border);position:sticky;top:0;background:#fff">${s}</th>`;
    const td = (s, st) => `<td style="padding:6px 8px;font-size:12px;border-bottom:1px solid var(--border);${st || ""}">${s}</td>`;
    $("eaList").innerHTML = rows.length ? `
      <table style="width:100%;border-collapse:collapse">
        <thead><tr>${th("")}${th("Сотрудник")}${th("Участок")}${th("Оценок")}${th("Первая")}${th("Последняя")}${th("Изменение")}</tr></thead>
        <tbody>${rows.map(p => {
          const fl = firstLast(p, type, sec);
          const n = evalsOf(p, type).length;
          let first = "—", last = "—", delta = "";
          if (fl) {
            if (fl.count > 1) first = `${fmt(fl.a)} <span style="color:var(--gray)">${esc(fl.first.date)}</span>`;
            last = `${fmt(fl.b)} <span style="color:var(--gray)">${esc(fl.last.date)}</span>`;
            if (fl.count > 1) {
              const d = Math.round((fl.b - fl.a) * 100) / 100;
              delta = d === 0 ? `<span style="color:var(--gray)">0</span>` : `<b style="color:${d > 0 ? C_UP : C_DOWN}">${fmtD(d)}</b>`;
            }
          }
          return `<tr>${td(`<input type="checkbox" data-k="${esc(p.key)}" ${S.selected[p.key] ? "checked" : ""}>`, "width:28px")}
            ${td(`<b>${esc(p.name)}</b><div style="font-size:11px;color:var(--gray)">${esc(p.position)}</div>`)}
            ${td(esc(p.site))}${td(String(n), "text-align:center")}${td(first)}${td(last)}${td(delta, "text-align:center")}</tr>`;
        }).join("")}</tbody></table>` : `<div style="padding:14px;font-size:12px;color:var(--gray)">Никого не найдено.</div>`;
    updateCount();
  }

  function chartTitle() {
    const sec = SECTIONS.find(s => s.key === $("eaSection").value).name;
    const site = $("eaSite").value, type = $("eaType").value;
    return {
      title: "Результаты обучения: первая и последняя оценка",
      sub: [sec, site === "all" ? "Алмалы и Ашыктас" : site, type === "all" ? "все типы техники" : type].join(" · "),
    };
  }

  function renderChart() {
    const card = $("eaChartCard");
    const type = $("eaType").value, sec = $("eaSection").value;
    const data = S.people.filter(p => S.selected[p.key]).map(p => ({ p, fl: firstLast(p, type, sec) })).filter(x => x.fl);
    const t = chartTitle();
    const head = `<div style="font-size:14px;font-weight:800;color:var(--navy)">${esc(t.title)}</div>
      <div style="font-size:11px;color:var(--gray);margin-bottom:6px">${esc(t.sub)}. Шкала 1–5.</div>`;
    if (!data.length) {
      card.innerHTML = head + `<div style="padding:18px 0;font-size:12px;color:var(--gray)">Отметьте сотрудников в списке выше — они появятся здесь.</div>`;
      return;
    }
    const n = data.length;
    const L = 26, R = 8, T = 30, B = 44;
    const W = Math.max(560, L + R + n * (n > 12 ? 64 : 84)), H = 250;
    const gw = (W - L - R) / n;
    const bw = Math.min(30, (gw - 18) / 2);
    const y = v => T + (5 - v) * ((H - T - B) / 5);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W > 900 ? W : "100%"}" style="display:block;${W > 900 ? "" : "max-width:" + W + "px"}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(t.title)}">`;
    for (let v = 1; v <= 5; v++) {
      s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#EEEBE4"/>`;
      s += `<text x="${L - 6}" y="${y(v) + 4}" font-size="10" fill="#9A958A" text-anchor="end">${v}</text>`;
    }
    s += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#CFCAC0"/>`;
    data.forEach(({ p, fl }, i) => {
      const cx = L + i * gw + gw / 2;
      const two = fl.count > 1;
      const bars = two ? [[fl.a, C_FIRST, fl.first], [fl.b, C_LAST, fl.last]] : [[fl.b, C_LAST, fl.last]];
      const x0 = cx - (bars.length * bw + (bars.length - 1) * 3) / 2;
      bars.forEach(([v, col, e], j) => {
        const x = x0 + j * (bw + 3);
        s += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="2" fill="${col}"><title>${esc(p.name)}: ${fmt(v)} — ${esc(e.date)}${e.equipmentModel ? ", " + esc(e.equipmentModel) : ""}</title></rect>`;
        s += `<text x="${x + bw / 2}" y="${y(v) - 4}" font-size="10.5" font-weight="700" fill="#1C1B19" text-anchor="middle">${fmt(v)}</text>`;
      });
      if (two) {
        const d = Math.round((fl.b - fl.a) * 100) / 100;
        s += `<text x="${cx}" y="${T - 14}" font-size="11" font-weight="700" fill="${d > 0 ? C_UP : d < 0 ? C_DOWN : "#7A7568"}" text-anchor="middle">${d === 0 ? "0" : fmtD(d)}</text>`;
      }
      const nm = shortName(p.name).split(" ");
      s += `<text x="${cx}" y="${H - B + 16}" font-size="11" fill="#1C1B19" text-anchor="middle">${esc(nm[0] || "")}</text>`;
      s += `<text x="${cx}" y="${H - B + 30}" font-size="10.5" fill="#7A7568" text-anchor="middle">${esc(nm.slice(1).join(" "))}${two ? "" : " (1 оц.)"}</text>`;
    });
    s += `</svg>`;

    const pairs = data.filter(x => x.fl.count > 1);
    let summary = "";
    if (pairs.length) {
      const avgA = pairs.reduce((a, x) => a + x.fl.a, 0) / pairs.length;
      const avgB = pairs.reduce((a, x) => a + x.fl.b, 0) / pairs.length;
      const up = pairs.filter(x => x.fl.b > x.fl.a).length, down = pairs.filter(x => x.fl.b < x.fl.a).length;
      const d = Math.round((avgB - avgA) * 100) / 100;
      summary = `<div style="font-size:12px;color:var(--navy);margin-top:6px;line-height:1.5">
        С повторной оценкой: ${pairs.length}. В среднем ${fmt(avgA)} → <b>${fmt(avgB)}</b>
        <b style="color:${d > 0 ? C_UP : d < 0 ? C_DOWN : "#7A7568"}">${d === 0 ? "без изменений" : fmtD(d)}</b>.
        Улучшили результат: ${up}, без изменений: ${pairs.length - up - down}, снизили: ${down}.</div>`;
    }
    const single = data.length - pairs.length;
    const legend = `<div style="display:flex;gap:14px;font-size:11px;color:var(--navy);margin-bottom:4px">
      <span style="display:inline-flex;align-items:center;gap:5px"><span style="width:10px;height:10px;border-radius:2px;background:${C_FIRST};display:inline-block"></span>Первая оценка</span>
      <span style="display:inline-flex;align-items:center;gap:5px"><span style="width:10px;height:10px;border-radius:2px;background:${C_LAST};display:inline-block"></span>Последняя оценка</span></div>`;
    card.innerHTML = head + legend + `<div style="overflow-x:auto">${s}</div>` + summary +
      (single ? `<div style="font-size:11px;color:var(--gray);margin-top:2px">С одной оценкой: ${single} — показан один столбик.</div>` : "");
  }

  async function downloadPng() {
    const card = $("eaChartCard");
    if (typeof html2canvas !== "function") { alert("Не загрузилась библиотека для картинки — обновите страницу."); return; }
    try {
      const canvas = await html2canvas(card, { backgroundColor: "#ffffff", scale: 2 });
      const a = document.createElement("a");
      const d = new Date();
      a.download = `Результаты обучения ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
    } catch (e) { alert("Не удалось сделать картинку: " + e.message); }
  }

  function printChart() {
    const w = window.open("", "_blank");
    if (!w) { alert("Браузер не дал открыть окно печати — разрешите всплывающие окна."); return; }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Результаты обучения</title>
      <style>body{font-family:Arial,sans-serif;margin:16mm;color:#1C1B19} :root{--navy:#1C1B19;--gray:#7A7568;--border:#E4E0D6}</style></head>
      <body>${$("eaChartCard").innerHTML}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  }

  async function open(rootId, fetchList) {
    S.root = $(rootId);
    S.fetch = fetchList;
    if (!S.root || S.loading) return;
    if (S.loaded) return;
    S.loading = true;
    S.root.innerHTML = `<div class="empty"><div class="empty-icon">⏳</div>Загружаю оценки...</div>`;
    try {
      const val = await fetchList();
      S.evals = (val && val.ok && Array.isArray(val.evaluations)) ? val.evaluations : (Array.isArray(val) ? val : []);
      S.people = buildPeople(S.evals);
      S.loaded = true;
      layout(); renderList(); renderChart();
    } catch (e) {
      S.root.innerHTML = `<div class="empty">Не удалось загрузить оценки: ${esc(e.message)}. <button type="button" class="btn-ghost" id="eaRetry">Повторить</button></div>`;
      const b = $("eaRetry"); if (b) b.addEventListener("click", () => open(rootId, fetchList));
    } finally { S.loading = false; }
  }

  // Принудительная перезагрузка (например, после сохранения новой оценки)
  function reset() { S.loaded = false; }

  // Отметить сотрудников программно (по ключам id:… / nm:…)
  function select(keys) { (keys || []).forEach(k => { S.selected[k] = true; }); if (S.loaded) { renderList(); renderChart(); } }

  window.EvalAnalysis = { open, reset, select, _buildPeople: buildPeople, _firstLast: firstLast, _shortName: shortName };
})();
