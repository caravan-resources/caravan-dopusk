/* Динамика оценок работника.
   Подключается в instructor.html (карточка работника) и training.html (история оценок).
   Если у работника две оценки и больше, над списком оценок появляются:
   1) график баллов трёх разделов по датам (шкала 1–5);
   2) сравнение последней оценки с предыдущей по пунктам (что выросло, что снизилось).
   Данные те же, что уже отдаёт сервер: getOperatorEvaluations и getEvaluationDetail.
   Серверная часть не меняется. */
(function () {
  const NAMES = ["Обязанности", "Техническое состояние", "Эксплуатация"];
  const KEYS = ["block1Score", "block2Score", "block3Score"];
  const COLORS = ["#2B6CB0", "#E8940C", "#2FA875"];
  let GEN = 0;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function num(v) {
    if (v === "" || v === null || v === undefined || v === "-") return null;
    const n = Number(String(v).replace(",", "."));
    return isNaN(n) ? null : n;
  }
  function fmt(n) {
    if (n === null) return "—";
    return String(Math.round(n * 100) / 100).replace(".", ",");
  }
  function parseDate(v) {
    const m = String(v || "").match(/^(\d{2})\.(\d{2})\.(\d{4})/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  function idNum(e) {
    const m = String(e.evalId || "").match(/(\d+)/);
    return m ? Number(m[1]) : 0;
  }
  // Старые → новые; при одной дате порядок по времени создания (evalId = метка времени)
  function chrono(list) {
    return (list || []).slice().sort((a, b) => {
      const da = parseDate(a.date), db = parseDate(b.date);
      const ta = da ? da.getTime() : 0, tb = db ? db.getTime() : 0;
      return ta !== tb ? ta - tb : idNum(a) - idNum(b);
    });
  }
  function shortDate(v) {
    const d = parseDate(v);
    if (!d) return esc(v);
    return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getFullYear()).slice(2);
  }

  function chartSvg(items) {
    const W = 600, H = 220, L = 30, R = 16, T = 16, B = 30;
    const n = items.length;
    const x = i => n === 1 ? (L + W - R) / 2 : L + 14 + i * ((W - L - R - 28) / (n - 1));
    const y = v => T + (5 - v) * ((H - T - B) / 4);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;max-width:${W}px" role="img" aria-label="Динамика оценок по разделам">`;
    for (let v = 1; v <= 5; v++) {
      s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#E4E0D6" stroke-width="1"/>`;
      s += `<text x="${L - 8}" y="${y(v) + 4}" font-size="11" fill="#7A7568" text-anchor="end">${v}</text>`;
    }
    const step = Math.max(1, Math.ceil(n / 8));
    items.forEach((e, i) => {
      if (i % step !== 0 && i !== n - 1) return;
      s += `<text x="${x(i)}" y="${H - B + 18}" font-size="11" fill="#7A7568" text-anchor="middle">${shortDate(e.date)}</text>`;
    });
    // Совпадающие баллы разделов не должны прятать друг друга: первая линия самая толстая,
    // следующие тоньше и рисуются поверх — при совпадении видны «кольцами»
    const lw = [6, 4, 2.2], rad = [7.5, 5.5, 3.8];
    KEYS.forEach((k, bi) => {
      const pts = items.map((e, i) => ({ i, v: num(e[k]), e })).filter(p => p.v !== null);
      if (!pts.length) return;
      if (pts.length > 1) {
        s += `<polyline fill="none" stroke="${COLORS[bi]}" stroke-width="${lw[bi]}" stroke-linejoin="round" stroke-linecap="round" points="${pts.map(p => x(p.i) + "," + y(p.v)).join(" ")}"/>`;
      }
      pts.forEach(p => {
        const tip = `${NAMES[bi]}: ${fmt(p.v)} — ${p.e.date}${p.e.equipmentModel ? ", " + p.e.equipmentModel : ""}${p.e.workType ? ", " + p.e.workType : ""}`;
        s += `<circle cx="${x(p.i)}" cy="${y(p.v)}" r="${rad[bi]}" fill="${COLORS[bi]}" stroke="#fff" stroke-width="1.2"><title>${esc(tip)}</title></circle>`;
      });
    });
    return s + `</svg>`;
  }

  // HTML блока динамики. Пусто, если оценок меньше двух.
  // prefix — чтобы id элементов не пересекались между страницами/карточками.
  function html(list, prefix) {
    const items = chrono(list);
    if (items.length < 2) return "";
    const last = items[items.length - 1], prev = items[items.length - 2];
    const legend = NAMES.map((nm, i) =>
      `<span style="display:inline-flex;align-items:center;gap:5px;margin-right:12px;white-space:nowrap"><span style="width:10px;height:10px;border-radius:50%;background:${COLORS[i]};display:inline-block"></span>${nm}</span>`).join("");
    const deltas = KEYS.map((k, i) => {
      const a = num(prev[k]), b = num(last[k]);
      if (a === null || b === null) return "";
      const d = Math.round((b - a) * 100) / 100;
      const color = d > 0 ? "var(--green,#2FA875)" : d < 0 ? "var(--red,#E5484D)" : "var(--gray,#7A7568)";
      const sign = d > 0 ? "+" : "";
      return `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px solid var(--border,#E4E0D6)">
        <span>${NAMES[i]}</span>
        <span>${fmt(a)} → <b>${fmt(b)}</b> <span style="color:${color};font-weight:700">${d === 0 ? "без изменений" : sign + fmt(d)}</span></span></div>`;
    }).join("");
    return `
      <div style="border:1px solid var(--border,#E4E0D6);border-radius:12px;padding:12px;margin-bottom:12px;background:#fff">
        <div style="font-size:13px;font-weight:800;color:var(--navy,#1C1B19);margin-bottom:2px">Динамика оценок</div>
        <div style="font-size:11px;color:var(--gray,#7A7568);margin-bottom:8px">Оценок: ${items.length}, с ${esc(items[0].date)} по ${esc(last.date)}. Баллы разделов по шкале 1–5.</div>
        <div style="font-size:11px;color:var(--navy,#1C1B19);margin-bottom:6px">${legend}</div>
        ${chartSvg(items)}
        <div style="font-size:12px;font-weight:700;color:var(--navy,#1C1B19);margin:10px 0 4px">Последняя оценка против предыдущей (${esc(prev.date)} → ${esc(last.date)})</div>
        <div style="font-size:12px;color:var(--navy,#1C1B19)">${deltas}</div>
        <div id="${prefix}_evalDynCompare" data-prev="${esc(prev.evalId)}" data-last="${esc(last.evalId)}" style="font-size:12px;color:var(--gray,#7A7568);margin-top:8px">Загружаю сравнение по пунктам...</div>
      </div>`;
  }

  function valText(block, v) {
    if (v === "" || v === null || v === undefined || v === "-") return "Н/Д";
    if (String(block) === "1") return String(v) === "1" ? "Да" : String(v) === "0" ? "Нет" : String(v);
    return fmt(num(v));
  }
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function byKey(arr) {
    const m = {};
    (Array.isArray(arr) ? arr : []).forEach(d => { m[String(d.block) + "|" + norm(d.itemText)] = d; });
    return m;
  }
  function sortNum(a, b) {
    const pa = String(a.itemNum || "").split(".").map(Number), pb = String(b.itemNum || "").split(".").map(Number);
    return (pa[0] - pb[0]) || ((pa[1] || 0) - (pb[1] || 0));
  }

  // Подгружает ответы двух последних оценок и заполняет сравнение по пунктам.
  // fetchDetail(evalId) → Promise<массив ответов getEvaluationDetail>.
  async function loadCompare(prefix, fetchDetail) {
    const el = document.getElementById(prefix + "_evalDynCompare");
    if (!el) return;
    const my = ++GEN;
    const prevId = el.getAttribute("data-prev"), lastId = el.getAttribute("data-last");
    let a, b;
    try {
      [a, b] = await Promise.all([fetchDetail(prevId), fetchDetail(lastId)]);
    } catch (e) {
      if (my !== GEN || !el.isConnected) return;
      el.textContent = "Сравнение по пунктам не загрузилось: " + e.message;
      return;
    }
    if (my !== GEN || !el.isConnected) return; // карточку уже сменили
    const A = byKey(a), Bm = byKey(b);
    const up = [], down = [], other = [];
    let same = 0;
    Object.keys(Bm).forEach(k => {
      const nb = Bm[k], na = A[k];
      if (!na) return;
      const va = String(nb.block) === "1" ? (String(na.value) === "1" ? 1 : String(na.value) === "0" ? 0 : null) : num(na.value);
      const vb = String(nb.block) === "1" ? (String(nb.value) === "1" ? 1 : String(nb.value) === "0" ? 0 : null) : num(nb.value);
      const row = { itemNum: nb.itemNum, text: nb.itemText, a: valText(na.block, na.value), b: valText(nb.block, nb.value) };
      if (va === null && vb === null) return;
      if (va === null || vb === null) { other.push(row); return; }
      if (vb > va) up.push(row); else if (vb < va) down.push(row); else same++;
    });
    const line = r => `<div style="padding:2px 0">${esc(r.itemNum)} ${esc(r.text)}: ${esc(r.a)} → <b>${esc(r.b)}</b></div>`;
    const group = (title, color, rows) => rows.length
      ? `<div style="margin-top:6px"><div style="font-weight:700;color:${color}">${title} (${rows.length})</div>${rows.sort(sortNum).map(line).join("")}</div>` : "";
    if (!up.length && !down.length && !other.length && !same) {
      el.textContent = "Пункты двух последних оценок не совпадают (разные критерии), сравнить по пунктам нельзя.";
      return;
    }
    el.style.color = "var(--navy,#1C1B19)";
    el.innerHTML =
      group("Выросло", "var(--green,#2FA875)", up) +
      group("Снизилось", "var(--red,#E5484D)", down) +
      group("Оценено только в одной из двух", "var(--gray,#7A7568)", other) +
      `<div style="margin-top:6px;color:var(--gray,#7A7568)">Без изменений: ${same} ${plural(same)}.</div>`;
  }
  function plural(n) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return "пункт";
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "пункта";
    return "пунктов";
  }

  window.EvalDynamics = { html, loadCompare, chrono };
})();
