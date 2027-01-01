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
  const C_UP = "#2FA875", C_DOWN = "#E5484D";
  const SCOL = { overallAvg: "#0F766E", block1Score: "#2B6CB0", block2Score: "#E8940C", block3Score: "#2FA875" };
  // Отмеченные разделы (галочки). Ничего не отмечено — берём эксплуатацию.
  function sections() {
    const sel = SECTIONS.filter(x => { const cb = document.getElementById("eaS_" + x.key); return cb && cb.checked; });
    return sel.length ? sel : [SECTIONS[3]];
  }
  function tint(hex) {
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const mix = c => Math.round(c + (255 - c) * 0.55);
    return "#" + [mix(r), mix(g), mix(b)].map(c => c.toString(16).padStart(2, "0")).join("");
  }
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
      <div class="hint" style="margin-bottom:10px">Все, кто прошёл оценку работы. Отметьте галочкой сотрудников, которых нужно показать на диаграмме: в списке все оценки каждого по датам, на диаграмме — первая и последняя оценка по отмеченным разделам.</div>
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
        <span style="font-size:12px;color:var(--gray)">Разделы:</span>
        ${SECTIONS.map(x => `<label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--navy);white-space:nowrap"><input type="checkbox" id="eaS_${x.key}"${x.key === "block3Score" ? " checked" : ""}>${x.name}</label>`).join("")}
        <button type="button" class="btn-ghost" id="eaPng" style="padding:6px 12px;font-size:12px">Скачать картинку</button>
        <button type="button" class="btn-ghost" id="eaPrint" style="padding:6px 12px;font-size:12px">Печать</button>
      </div>
      <div id="eaChartCard" style="border:1px solid var(--border);border-radius:12px;padding:12px 14px;background:#fff"></div>`;
    ["eaSearch"].forEach(id => $(id).addEventListener("input", renderList));
    ["eaSite", "eaType", "eaOnly2"].forEach(id => $(id).addEventListener("change", () => { renderList(); renderChart(); }));
    SECTIONS.forEach(x => $("eaS_" + x.key).addEventListener("change", () => { renderList(); renderChart(); }));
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
    const type = $("eaType").value, ss = sections();
    const rows = visible();
    const th = t => `<th style="text-align:left;padding:7px 8px;font-size:11px;color:var(--gray);font-weight:700;border-bottom:1px solid var(--border);position:sticky;top:0;background:#fff">${t}</th>`;
    const td = (t, st) => `<td style="padding:6px 8px;font-size:12px;border-bottom:1px solid var(--border);vertical-align:top;${st || ""}">${t}</td>`;
    $("eaList").innerHTML = rows.length ? `
      <table style="width:100%;border-collapse:collapse">
        <thead><tr>${th("")}${th("Сотрудник")}${th("Участок")}${th("Оценки по датам" + (ss.length > 1 ? ": " + ss.map(x => x.name.toLowerCase()).join(" / ") : ""))}${th("Изменение")}</tr></thead>
        <tbody>${rows.map(p => {
          const all = evalsOf(p, type);
          const dates = all.map(e => `<span style="display:inline-block;white-space:nowrap;margin:1px 10px 1px 0"><span style="color:var(--gray)">${esc(e.date)}</span> <b>${ss.map(x => fmt(num(e[x.key]))).join(" / ")}</b></span>`).join("") || "—";
          const deltas = ss.map(x => {
            const fl = firstLast(p, type, x.key);
            if (!fl || fl.count < 2) return "";
            const d = Math.round((fl.b - fl.a) * 100) / 100;
            const label = ss.length > 1 ? `<span style="color:var(--gray);font-weight:400">${esc(x.name)}:</span> ` : "";
            return `<div style="white-space:nowrap">${label}${d === 0 ? `<span style="color:var(--gray)">0</span>` : `<b style="color:${d > 0 ? C_UP : C_DOWN}">${fmtD(d)}</b>`}</div>`;
          }).join("");
          return `<tr>${td(`<input type="checkbox" data-k="${esc(p.key)}" ${S.selected[p.key] ? "checked" : ""}>`, "width:28px")}
            ${td(`<b>${esc(p.name)}</b><div style="font-size:11px;color:var(--gray)">${esc(p.position)}</div>`)}
            ${td(esc(p.site))}${td(dates)}${td(deltas)}</tr>`;
        }).join("")}</tbody></table>` : `<div style="padding:14px;font-size:12px;color:var(--gray)">Никого не найдено.</div>`;
    updateCount();
  }

  // Все отмеченные разделы в одной диаграмме, общая шкала 1–5. У каждого сотрудника группа
  // столбиков, цвет — раздел. При двух оценках и больше: светлый — первая, насыщенный — последняя.
  function renderChart() {
    const card = $("eaChartCard");
    const type = $("eaType").value, site = $("eaSite").value, ss = sections();
    const people = S.people.filter(p => S.selected[p.key] && evalsOf(p, type).length);
    const sub = [site === "all" ? "Алмалы и Ашыктас" : site, type === "all" ? "все типы техники" : type].join(" · ");
    const head = `<div style="font-size:14px;font-weight:800;color:var(--navy)">Результаты обучения: оценки работы</div>
      <div style="font-size:11px;color:var(--gray)">${esc(sub)}. Шкала 1–5.</div>`;
    if (!people.length) {
      card.innerHTML = head + `<div style="padding:18px 0;font-size:12px;color:var(--gray)">Отметьте сотрудников в списке выше — они появятся здесь.</div>`;
      return;
    }
    const rows = people.map(p => ({ p, v: ss.map(x => firstLast(p, type, x.key)) }));
    const anyTwo = rows.some(r => r.v.some(fl => fl && fl.count > 1));
    const per = anyTwo ? 2 : 1;
    const bw = ss.length * per > 6 ? 14 : 20;
    const groupW = ss.length * (per * bw + (per - 1) * 2) + (ss.length - 1) * 6 + 26;
    const L = 26, R = 8, T = 22, B = 56, H = 264;
    const W = Math.max(560, L + R + rows.length * Math.max(groupW, 84));
    const gw = (W - L - R) / rows.length;
    const y = v => T + (5 - v) * ((H - T - B) / 5);
    const y0 = y(0);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W > 900 ? W : "100%"}" style="display:block;${W > 900 ? "" : "max-width:" + W + "px"}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Оценки работы">`;
    for (let v = 1; v <= 5; v++) {
      s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#EEEBE4"/>`;
      s += `<text x="${L - 6}" y="${y(v) + 4}" font-size="10" fill="#9A958A" text-anchor="end">${v}</text>`;
    }
    s += `<line x1="${L}" x2="${W - R}" y1="${y0}" y2="${y0}" stroke="#CFCAC0"/>`;
    const fsz = bw < 18 ? 9 : 10;
    rows.forEach((r, i) => {
      const cx = L + i * gw + gw / 2;
      let x = cx - (groupW - 26) / 2;
      ss.forEach((sec, si) => {
        const fl = r.v[si];
        if (!fl) { x += per * bw + (per - 1) * 2 + 6; return; }
        const bars = fl.count > 1 ? [[fl.a, tint(SCOL[sec.key]), fl.first], [fl.b, SCOL[sec.key], fl.last]] : [[fl.b, SCOL[sec.key], fl.last]];
        if (anyTwo && fl.count === 1) x += bw + 2;
        bars.forEach(([v, col, e]) => {
          s += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y0 - y(v)}" rx="2" fill="${col}"><title>${esc(r.p.name)} — ${esc(sec.name)}: ${fmt(v)}, ${esc(e.date)}${e.equipmentModel ? ", " + esc(e.equipmentModel) : ""}</title></rect>`;
          s += `<text x="${x + bw / 2}" y="${y(v) - 3}" font-size="${fsz}" font-weight="700" fill="#1C1B19" text-anchor="middle">${fmt(v)}</text>`;
          x += bw + 2;
        });
        x += 4;
      });
      const nm = shortName(r.p.name).split(" ");
      const one = r.v.every(fl => !fl || fl.count < 2);
      s += `<text x="${cx}" y="${H - B + 16}" font-size="11" fill="#1C1B19" text-anchor="middle">${esc(nm[0] || "")}</text>`;
      s += `<text x="${cx}" y="${H - B + 30}" font-size="10.5" fill="#7A7568" text-anchor="middle">${esc(nm.slice(1).join(" "))}${anyTwo && one ? " (1 оц.)" : ""}</text>`;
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
      ss.map(x => `<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:10px;height:10px;border-radius:2px;background:${SCOL[x.key]};display:inline-block"></span>${esc(x.name)}</span>`).join("") + `</div>` +
      (anyTwo ? `<div style="font-size:11px;color:var(--gray)">Светлый столбик — первая оценка, насыщенный — последняя.</div>` : "");
    // Резюме: короткий текст по отмеченным разделам, собирается из тех же цифр, что на диаграмме
    const sn = p => shortName(p.name);
    const nPairs = rows.filter(r => r.v.some(fl => fl && fl.count > 1)).length;
    const lines = [`Выбрано сотрудников: ${rows.length}${nPairs ? `, с повторной оценкой: ${nPairs}` : ", повторных оценок нет"}.`];
    ss.forEach(x => {
      const si = ss.indexOf(x);
      const items = rows.map(r => ({ p: r.p, fl: r.v[si] })).filter(it => it.fl);
      if (!items.length) return;
      const pairs = items.filter(it => it.fl.count > 1);
      let t = `<b>${esc(x.name)}.</b> `;
      if (pairs.length) {
        const avgA = pairs.reduce((a, it) => a + it.fl.a, 0) / pairs.length, avgB = pairs.reduce((a, it) => a + it.fl.b, 0) / pairs.length;
        const d = Math.round((avgB - avgA) * 100) / 100;
        const up = pairs.filter(it => it.fl.b > it.fl.a), down = pairs.filter(it => it.fl.b < it.fl.a);
        if (!up.length && !down.length) t += `Без изменений у всех ${pairs.length} с повторной оценкой (в среднем ${fmt(avgB)}).`;
        else {
          t += `В среднем ${fmt(avgA)} → ${fmt(avgB)} (<span style="color:${d > 0 ? C_UP : d < 0 ? C_DOWN : "#7A7568"};font-weight:700">${d === 0 ? "0" : fmtD(d)}</span>). Улучшили ${up.length} из ${pairs.length}` + (down.length ? `, снизили ${down.length}` : "") + ".";
          const best = up.slice().sort((a, b) => (b.fl.b - b.fl.a) - (a.fl.b - a.fl.a))[0];
          if (best) t += ` Наибольший рост — ${esc(sn(best.p))} (${fmtD(Math.round((best.fl.b - best.fl.a) * 100) / 100)}).`;
          if (down.length) t += ` Снизили: ${down.map(it => `${esc(sn(it.p))} (${fmtD(Math.round((it.fl.b - it.fl.a) * 100) / 100)})`).join(", ")}.`;
        }
      } else {
        const avgB = items.reduce((a, it) => a + it.fl.b, 0) / items.length;
        t += `Средний балл ${fmt(avgB)}.`;
        if (items.length > 1) {
          const sorted = items.slice().sort((a, b) => b.fl.b - a.fl.b);
          if (sorted[0].fl.b !== sorted[sorted.length - 1].fl.b)
            t += ` Выше всех — ${esc(sn(sorted[0].p))} (${fmt(sorted[0].fl.b)}), ниже всех — ${esc(sn(sorted[sorted.length - 1].p))} (${fmt(sorted[sorted.length - 1].fl.b)}).`;
        }
      }
      const low = items.filter(it => it.fl.b < 3);
      if (low.length) t += ` <span style="color:${C_DOWN}">Ниже 3 по последней оценке: ${low.map(it => `${esc(sn(it.p))} (${fmt(it.fl.b)})`).join(", ")}.</span>`;
      lines.push(t);
    });
    const summary = `<div style="margin-top:8px;padding:8px 10px;background:#F7F5F0;border-radius:8px">
      <div style="font-size:12px;font-weight:800;color:var(--navy);margin-bottom:2px">Резюме</div>
      ${lines.map(l => `<div>${l}</div>`).join("")}</div>`;
    card.innerHTML = head + legend + `<div style="overflow-x:auto">${s}</div>` +
      `<div style="font-size:12px;color:var(--navy);line-height:1.6">${summary}</div>`;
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
