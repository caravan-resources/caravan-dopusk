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

  // Столбики: группа на каждую оценку (последние 8), в группе три раздела, над столбиком балл
  function chartSvg(all) {
    const items = all.slice(-8);
    const n = items.length;
    const W = 600, H = 170, L = 24, R = 8, T = 18, B = 26;
    const gw = (W - L - R) / n;
    const bw = Math.min(34, (gw - 16) / 3);
    const y = v => T + (5 - v) * ((H - T - B) / 5);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;max-width:${W}px" role="img" aria-label="Оценки по разделам">`;
    for (let v = 1; v <= 5; v++) {
      s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#EEEBE4" stroke-width="1"/>`;
      s += `<text x="${L - 6}" y="${y(v) + 4}" font-size="10" fill="#9A958A" text-anchor="end">${v}</text>`;
    }
    s += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#CFCAC0" stroke-width="1"/>`;
    items.forEach((e, i) => {
      const gx = L + i * gw + (gw - 3 * bw - 8) / 2;
      KEYS.forEach((k, bi) => {
        const v = num(e[k]);
        const x = gx + bi * (bw + 4);
        if (v === null) {
          s += `<text x="${x + bw / 2}" y="${y(0) - 4}" font-size="10" fill="#9A958A" text-anchor="middle">н/д</text>`;
          return;
        }
        const tip = `${NAMES[bi]}: ${fmt(v)} — ${e.date}${e.equipmentModel ? ", " + e.equipmentModel : ""}${e.workType ? ", " + e.workType : ""}`;
        s += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="2" fill="${COLORS[bi]}"><title>${esc(tip)}</title></rect>`;
        s += `<text x="${x + bw / 2}" y="${y(v) - 4}" font-size="${n > 5 ? 9 : 11}" font-weight="700" fill="#1C1B19" text-anchor="middle">${fmt(v)}</text>`;
      });
      s += `<text x="${L + i * gw + gw / 2}" y="${H - 8}" font-size="11" fill="#7A7568" text-anchor="middle">${shortDate(e.date)}</text>`;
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
      `<span style="display:inline-flex;align-items:center;gap:5px;margin-left:10px;white-space:nowrap"><span style="width:10px;height:10px;border-radius:2px;background:${COLORS[i]};display:inline-block"></span>${nm}</span>`).join("");
    const deltas = KEYS.map((k, i) => {
      const pa = num(prev[k]), pb = num(last[k]);
      if (pa === null && pb === null) return "";
      if (pa === null || pb === null) return `${NAMES[i]} ${fmt(pa)} → ${fmt(pb)}`;
      const d = Math.round((pb - pa) * 100) / 100;
      if (d === 0) return `${NAMES[i]} <b>${fmt(pb)}</b> <span style="color:var(--gray,#7A7568)">без изменений</span>`;
      const color = d > 0 ? "var(--green,#2FA875)" : "var(--red,#E5484D)";
      return `${NAMES[i]} ${fmt(pa)} → <b>${fmt(pb)}</b> <b style="color:${color}">${d > 0 ? "+" : ""}${fmt(d)}</b>`;
    }).filter(Boolean).join(" · ");
    return `
      <div style="border:1px solid var(--border,#E4E0D6);border-radius:12px;padding:10px 12px;margin-bottom:12px;background:#fff">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:4px">
          <div style="font-size:13px;font-weight:800;color:var(--navy,#1C1B19)">Динамика оценок</div>
          <div style="font-size:11px;color:var(--navy,#1C1B19)">${legend}</div>
        </div>
        ${chartSvg(items)}
        ${items.length > 8 ? `<div style="font-size:11px;color:var(--gray,#7A7568)">Показаны последние 8 из ${items.length} оценок.</div>` : ""}
        <div style="font-size:12px;color:var(--navy,#1C1B19);margin-top:6px;line-height:1.5"><span style="color:var(--gray,#7A7568)">${esc(prev.date)} → ${esc(last.date)}:</span> ${deltas}</div>
        <div id="${prefix}_evalDynCompare" data-prev="${esc(prev.evalId)}" data-last="${esc(last.evalId)}" style="font-size:12px;color:var(--gray,#7A7568);margin-top:4px;line-height:1.5">Загружаю сравнение по пунктам...</div>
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
    const part = r => `${esc(r.itemNum)} ${esc(r.text)} ${esc(r.a)} → ${esc(r.b)}`;
    const group = (title, color, rows) => rows.length
      ? `<div><b style="color:${color}">${title}:</b> ${rows.sort(sortNum).map(part).join("; ")}</div>` : "";
    if (!up.length && !down.length && !other.length && !same) {
      el.textContent = "Пункты двух последних оценок не совпадают (разные критерии), сравнить по пунктам нельзя.";
      return;
    }
    el.style.color = "var(--navy,#1C1B19)";
    el.innerHTML =
      group("Выросло", "var(--green,#2FA875)", up) +
      group("Снизилось", "var(--red,#E5484D)", down) +
      (!down.length ? `<div><b style="color:var(--gray,#7A7568)">Снизилось:</b> нет</div>` : "") +
      group("Оценено только в одной из двух", "var(--gray,#7A7568)", other) +
      `<div style="color:var(--gray,#7A7568)">Без изменений: ${same} ${plural(same)}.</div>`;
  }
  function plural(n) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return "пункт";
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "пункта";
    return "пунктов";
  }

  window.EvalDynamics = { html, loadCompare, chrono };
})();
