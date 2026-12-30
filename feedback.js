/* Обратная связь: форма «Сообщить» для рабочих панелей и раздел «Обращения» в Оперативной базе.
   Сервер: getFeedback, submitFeedback, updateFeedback (Код.gs), лист «Обращения».
   FB.panel({ url, panel, host, context }) — кнопки в шапке панели; FB.report(текст, обстоятельства) — форма от места ошибки.
   FB.inbox({ url, host, onCount }) — список обращений для мастера.
   Без связи обращение лежит в общей очереди outbox.js; clientId не даёт записать его дважды. */
(function (g) {
  const KIND = { bug: "Не работает", ask: "Вопрос", idea: "Предложение" };
  const ST = { new: "Ждёт ответа", answered: "Есть ответ", done: "Решено", wait: "Ждёт связи" };
  const PANELS = { bvr: "Панель БВР" };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const lsGet = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const NOLINK = "Нет связи с сервером. Повторите.";

  const css = `
.fb-btn{font:700 14px/1.2 sans-serif;font-family:inherit;min-height:40px;padding:8px 14px;border:1.5px solid #CBD5E1;border-radius:8px;background:#fff;color:#0B1A35;cursor:pointer}
.fb-btn.g{background:#F4A52A;border-color:#F4A52A}.fb-btn.on{background:#0B1A35;border-color:#0B1A35;color:#fff}.fb-btn:disabled{opacity:.5;cursor:default}
.fb-btn:focus-visible{outline:3px solid #2563EB;outline-offset:2px}
.fb-link{border:0;background:none;padding:4px 0;font:inherit;font-weight:700;text-decoration:underline;color:inherit;cursor:pointer}
.fb-n{display:inline-block;background:#DC2626;color:#fff;border-radius:99px;font-size:12px;font-weight:700;padding:1px 7px;margin-left:5px}
.fb-dlg{width:min(600px,calc(100vw - 24px));max-height:88vh;margin:auto;overflow:auto;border:0;border-radius:14px;padding:16px;background:#F1F5F9;color:#0B1A35;font-size:15px;line-height:1.45}
.fb-dlg::backdrop{background:rgba(11,26,53,.55)}
.fb-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.fb-sp{justify-content:space-between}
.fb-card{background:#fff;color:#0B1A35;border-radius:12px;padding:14px;margin-top:12px;box-shadow:0 1px 6px rgba(0,0,0,.07);font-size:15px;line-height:1.45}
.fb-in{display:block;width:100%;box-sizing:border-box;font:16px/1.4 sans-serif;font-family:inherit;padding:10px;border:1.5px solid #CBD5E1;border-radius:8px;background:#fff;color:#0B1A35}
textarea.fb-in{min-height:84px;resize:vertical}.fb-lb{display:block;font-size:13px;font-weight:700;margin:10px 0 4px}
.fb-tag{font-size:13px;font-weight:700;padding:2px 8px;border-radius:6px;background:#FEF2F2;color:#B91C1C}.fb-tag.answered,.fb-tag.wait{background:#FFFBEB;color:#92400E}.fb-tag.done{background:#F0FDF4;color:#166534}
.fb-m{border-radius:10px;padding:8px 11px;margin:7px 0;background:#F1F5F9;max-width:92%;width:fit-content;white-space:pre-wrap;overflow-wrap:anywhere}.fb-m.me{background:#FEF0D6;margin-left:auto}
.fb-sm,.fb-m small{display:block;font-size:13px;color:#475569}.fb-err{color:#B91C1C;font-size:14px;margin:6px 0;min-height:1.2em}
.fb-ctx{background:#F1F5F9;border-radius:8px;padding:9px 11px;font-size:13px;margin:10px 0}`;
  let styled = false;
  function style() { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); }

  async function get(url, panel) {
    const r = await fetch(url + "?action=getFeedback" + (panel ? "&panel=" + panel : "") + "&_=" + Date.now()).then(x => x.json());
    if (!r || !r.ok || !Array.isArray(r.items)) throw new Error(r && r.error ? r.error : "ответ сервера не распознан");
    return r;
  }
  const post = (url, body) => fetch(url, { method: "POST", body: JSON.stringify(body) }).then(r => r.json());

  // Снимок уменьшаем: телефонное фото на 5 МБ по карьерной связи не уйдёт
  function shrink(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        const k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement("canvas");
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", .8).split(",")[1]);
      };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("не картинка")); };
      im.src = u;
    });
  }

  const thread = (t, me) => (t.thread || []).map(m => '<div class="fb-m' + (m.r === me ? " me" : "") + '">' + esc(m.t) + "<small>" + esc(m.by) + ", " + esc(m.at) + "</small></div>").join("");
  const head = t => '<div class="fb-row fb-sp"><b>' + esc(KIND[t.kind] || t.kind) + '</b><span class="fb-tag ' + esc(t.status) + '">' + esc(ST[t.status] || t.status) + "</span></div>";
  const photo = t => /^https:\/\//.test(t.photoUrl || "") ? '<a href="' + esc(t.photoUrl) + '" target="_blank" rel="noopener" style="font-size:14px">Открыть фото</a>' : "";
  const keyOf = t => t.id + "|" + (t.thread || []).length;   // новый ответ — новый ключ

  // ═════════ форма и список в рабочей панели ═════════
  let P = null, ITEMS = null, QUEUE = [], LOADERR = "", view = "form", draft = {}, noFor = "", dlg = null, btnMine = null, sending = false;
  const SEEN = () => "fb.seen." + P.panel, BY = "bvr.checkBy";
  const seen = () => { try { return JSON.parse(lsGet(SEEN()) || "[]"); } catch (e) { return []; } };

  function badge() {
    const s = seen(), n = (ITEMS || []).filter(t => t.status === "answered" && s.indexOf(keyOf(t)) < 0).length;
    btnMine.innerHTML = "Обращения" + (n ? '<span class="fb-n">' + n + "</span>" : "");
  }
  function markSeen() { if (ITEMS) lsSet(SEEN(), JSON.stringify(ITEMS.filter(t => t.status === "answered").map(keyOf))); badge(); }

  async function refresh() {
    try { QUEUE = (await OB.all()).filter(i => i.body && i.body.action === "submitFeedback" && i.body.panel === P.panel); } catch (e) { QUEUE = []; }
    for (const it of QUEUE.slice()) {   // шлём только свои записи: у чек-листов и смен своя отправка
      let r;
      try { r = await post(P.url, it.body); } catch (e) { break; }
      if (r && r.ok) { await OB.remove(it.id); QUEUE = QUEUE.filter(x => x !== it); }
    }
    try { ITEMS = (await get(P.url, P.panel)).items; LOADERR = ""; } catch (e) { LOADERR = "Не удалось загрузить обращения. Проверьте связь и откройте список ещё раз."; }
    badge();
    if (dlg.open && view === "mine" && !noFor) { draw(); markSeen(); }
  }

  function draw(err) {
    let h = '<div class="fb-row fb-sp"><b style="font-size:18px">' + (view === "form" ? "Что случилось?" : "Обращения") + '</b><button type="button" class="fb-btn" data-a="close">Закрыть</button></div>';
    if (view === "form") {
      h += '<div class="fb-card"><div class="fb-row">' + Object.keys(KIND).map(k => '<button type="button" class="fb-btn' + (draft.kind === k ? " on" : "") + '" aria-pressed="' + (draft.kind === k) + '" data-a="kind" data-x="' + k + '">' + KIND[k] + "</button>").join("") + "</div>" +
        '<label class="fb-lb" for="fbText">Опишите своими словами</label><textarea class="fb-in" id="fbText" maxlength="1500">' + esc(draft.text) + "</textarea>" +
        '<label class="fb-lb" for="fbBy">Фамилия</label><input class="fb-in" id="fbBy" maxlength="80" value="' + esc(draft.by) + '">' +
        '<label class="fb-lb" for="fbPhoto">Фото или снимок экрана, если есть</label><input class="fb-in" type="file" id="fbPhoto" accept="image/*">' + (draft.photo ? '<div class="fb-sm">Снимок приложен</div>' : "") +
        '<div class="fb-ctx"><b>Приложится само:</b> ' + esc(draft.context) + "</div>" +
        '<div class="fb-err" role="alert">' + esc(err) + '</div><div class="fb-row"><button type="button" class="fb-btn g" data-a="send"' + (sending ? " disabled" : "") + ">" + (sending ? "Отправляю…" : "Отправить") + '</button><button type="button" class="fb-btn" data-a="mine">Все обращения</button></div></div>';
    } else {
      h += '<div class="fb-row" style="margin-top:10px"><button type="button" class="fb-btn g" data-a="new">Новое обращение</button></div>' +
        ((err || LOADERR) ? '<div class="fb-err" role="alert">' + esc(err || LOADERR) + "</div>" : "");
      h += QUEUE.map(q => ({ kind: q.body.kind, status: "wait", context: q.lastError || "Уйдёт само, когда появится связь и панель будет открыта.", thread: [{ r: "u", by: q.body.by, at: "не отправлено", t: q.body.text }] })).concat(ITEMS || []).map(t =>
        '<div class="fb-card">' + head(t) + '<div class="fb-sm">' + esc(t.context) + "</div>" + photo(t) + thread(t, "u") +
        (t.status !== "answered" ? "" : noFor === t.id ? '<label class="fb-lb" for="fbNo">Что осталось не так</label><textarea class="fb-in" id="fbNo" maxlength="1500"></textarea><div class="fb-row" style="margin-top:8px"><button type="button" class="fb-btn g" data-a="noSend" data-x="' + esc(t.id) + '">Отправить</button><button type="button" class="fb-btn" data-a="noCancel">Отмена</button></div>' :
          '<div class="fb-row"><button type="button" class="fb-btn g" data-a="ok" data-x="' + esc(t.id) + '">Помогло</button><button type="button" class="fb-btn" data-a="no" data-x="' + esc(t.id) + '">Не помогло</button></div>') + "</div>").join("") ||
        '<div class="fb-card">' + (ITEMS ? "Обращений пока нет." : "Загружаю…") + "</div>";
    }
    dlg.innerHTML = h;
    if (view !== "form") return;
    const f = id => dlg.querySelector(id);
    f("#fbText").oninput = e => { draft.text = e.target.value; };
    f("#fbBy").oninput = e => { draft.by = e.target.value; };
    f("#fbPhoto").onchange = async e => {
      const file = e.target.files[0], d = draft; d.photo = "";
      if (!file) return;
      d.busy = shrink(file).then(b => { d.photo = b; }, () => { f("#fbPhoto").value = ""; f(".fb-err").textContent = "Этот файл не открылся как картинка. Приложите фото JPG или PNG."; });
    };
  }

  async function send() {
    const d = draft;
    d.text = d.text.trim(); d.by = d.by.trim();
    if (!d.text) { draw("Опишите, что случилось."); dlg.querySelector("#fbText").focus(); return; }
    if (!d.by) { draw("Укажите фамилию."); dlg.querySelector("#fbBy").focus(); return; }
    sending = true; draw();
    if (d.busy) await d.busy;
    lsSet(BY, d.by);
    const body = { action: "submitFeedback", clientId: d.id, panel: P.panel, kind: d.kind, text: d.text, by: d.by, context: d.context };
    if (d.photo) { body.photo = d.photo; body.mime = "image/jpeg"; }
    let err = "";
    try {
      const r = await post(P.url, body);
      if (!r || !r.ok) err = r && r.error ? r.error : "Обращение не отправлено. Повторите.";
    } catch (e) {
      try { await OB.add({ id: d.id, createdAt: Date.now(), body: body, label: "Обращение" }); QUEUE.push({ body: body }); }
      catch (e2) { err = NOLINK; }
    }
    sending = false;
    if (err) { draw(err); return; }
    draft = {}; view = "mine"; draw(); refresh();
  }

  async function act(id, op, text) {
    dlg.querySelectorAll("button").forEach(b => { b.disabled = true; });
    let err = "";
    try { const r = await post(P.url, { action: "updateFeedback", id: id, op: op, text: text || "", by: lsGet(BY) }); if (!r || !r.ok) err = r && r.error ? r.error : "Не сохранилось. Повторите."; }
    catch (e) { err = NOLINK; }
    if (err) { dlg.querySelectorAll("button").forEach(b => { b.disabled = false; }); if (op === "no") alertIn(err); else draw(err); return; }
    noFor = ""; await refresh();
  }
  function alertIn(t) { let e = dlg.querySelector(".fb-err"); if (!e) { e = document.createElement("div"); e.className = "fb-err"; e.setAttribute("role", "alert"); dlg.querySelector("#fbNo").after(e); } e.textContent = t; }

  function openForm(text, extra) {
    if (sending) { dlg.open || dlg.showModal(); return; }
    // недописанный текст не теряем, если форму просто закрыли и открыли снова
    if (text || !draft.text) draft = { id: "fb" + Date.now() + Math.random().toString(36).slice(2, 8), kind: "bug", text: text || "", by: lsGet(BY), photo: "" };
    const now = new Date().toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Almaty" });
    draft.context = [P.context ? P.context() : "", extra || "", now].filter(Boolean).join(", ");
    view = "form"; draw(); if (!dlg.open) dlg.showModal();
    const t = dlg.querySelector("#fbText"); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  }
  function openMine() { view = "mine"; noFor = ""; draw(); if (!dlg.open) dlg.showModal(); markSeen(); refresh(); }

  function panel(o) {
    if (P) return;
    P = o; style();
    dlg = document.createElement("dialog"); dlg.className = "fb-dlg"; dlg.setAttribute("aria-label", "Обратная связь"); document.body.appendChild(dlg);
    const a = document.createElement("button"); btnMine = document.createElement("button");
    a.type = btnMine.type = "button"; a.className = "fb-btn g"; btnMine.className = "fb-btn"; a.textContent = "Сообщить";
    a.onclick = () => openForm(); btnMine.onclick = openMine;
    o.host.classList.add("fb-row"); o.host.append(a, btnMine); badge();
    dlg.addEventListener("click", e => {
      const b = e.target.closest("button[data-a]"); if (!b) return;
      const x = b.dataset.x;
      ({ close: () => dlg.close(), kind: () => { draft.kind = x; draw(); dlg.querySelector('[data-x="' + x + '"]').focus(); }, send: send, mine: openMine, new: () => openForm(),
        ok: () => act(x, "ok"), no: () => { noFor = x; draw(); dlg.querySelector("#fbNo").focus(); }, noCancel: () => { noFor = ""; draw(); }, noSend: () => act(x, "no", dlg.querySelector("#fbNo").value) })[b.dataset.a]();
    });
    refresh();
    g.addEventListener("online", refresh);
    setInterval(() => { if (!document.hidden) refresh(); }, 180000);
  }

  // Ссылка «Сообщить о проблеме» под текстом ошибки
  function link(el, text, extra) {
    if (!P) return;
    const b = document.createElement("button"); b.type = "button"; b.className = "fb-link"; b.textContent = "Сообщить о проблеме";
    b.onclick = () => openForm(text, extra);
    el.append(document.createElement("br"), b);
  }

  // ═════════ раздел «Обращения» в Оперативной базе ═════════
  function inbox(o) {
    style();
    let items = null, tg = true, filter = "open", err = "", drafts = {}, busy = false;
    const open = t => t.status !== "done";
    function draw() {
      const L = (items || []).filter(t => filter === "all" || (filter === "open") === open(t));
      o.host.innerHTML = '<div class="fb-row">' + [["open", "В работе"], ["done", "Решённые"], ["all", "Все"]].map(f => '<button type="button" class="fb-btn' + (filter === f[0] ? " on" : "") + '" aria-pressed="' + (filter === f[0]) + '" data-f="' + f[0] + '">' + f[1] + "</button>").join("") +
        '<button type="button" class="fb-btn" data-f="">Обновить</button></div>' + (err ? '<div class="fb-err" role="alert">' + esc(err) + "</div>" : "") +
        (items && !tg ? '<div class="fb-sm" style="margin-top:8px">Уведомления в Telegram ещё не подключены, обращения видны только здесь.</div>' : "") +
        (L.map(t => '<div class="fb-card">' + head(t) + '<div class="fb-sm">' + esc(PANELS[t.panel] || t.panel) + (t.context ? " · " + esc(t.context) : "") + "</div>" + photo(t) + thread(t, "o") +
          (t.status === "new" ? '<label class="fb-lb" for="r-' + esc(t.id) + '">Ответ</label><textarea class="fb-in" maxlength="1500" id="r-' + esc(t.id) + '" data-r="' + esc(t.id) + '">' + esc(drafts[t.id]) + '</textarea><div class="fb-row" style="margin-top:8px"><button type="button" class="fb-btn g" data-s="' + esc(t.id) + '"' + (busy ? " disabled" : "") + ">Ответить</button></div>" :
            t.status === "answered" ? '<div class="fb-sm">Ждём, подтвердят ли, что помогло.</div>' : "") + "</div>").join("") || '<div class="fb-card">' + (items ? "Здесь пусто." : err ? "Список не загружен." : "Загружаю…") + "</div>");
      if (items) o.onCount(items.filter(t => t.status === "new").length);
    }
    async function load(quiet) {
      try { const r = await get(o.url); items = r.items; tg = !!r.telegram; err = ""; }
      catch (e) { err = "Не удалось загрузить обращения: " + e.message; }
      if (quiet && o.host.contains(document.activeElement)) { if (items) o.onCount(items.filter(t => t.status === "new").length); return; }   // не перерисовываем под руками
      draw();
    }
    o.host.addEventListener("input", e => { if (e.target.dataset.r) drafts[e.target.dataset.r] = e.target.value; });
    o.host.addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b || busy) return;
      if (b.dataset.f) { filter = b.dataset.f; draw(); return; }
      if (b.dataset.f === "") { b.disabled = true; load(); return; }
      const id = b.dataset.s, text = (drafts[id] || "").trim();
      if (!id) return;
      if (!text) { document.getElementById("r-" + id).focus(); return; }
      busy = true; b.disabled = true; b.textContent = "Отправляю…"; let bad = "";
      try { const r = await post(o.url, { action: "updateFeedback", id: id, op: "reply", text: text }); if (r && r.ok) delete drafts[id]; else bad = r && r.error ? r.error : "Ответ не отправлен. Повторите."; }
      catch (x) { bad = NOLINK; }
      busy = false;
      if (bad) { err = bad; draw(); } else load();
    });
    draw(); load();
    setInterval(() => { if (!document.hidden) load(true); }, 120000);
    return { load: load };
  }

  g.FB = { panel: panel, report: openForm, link: link, inbox: inbox };
})(window);
