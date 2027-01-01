/* Вход в панели Опербазы через сервер (01.01.2027).
   Раньше PIN проверялся только на странице и лежал в открытом коде сайта, а сервер
   отдавал данные любому, кто знает его адрес. Теперь:
   1) checkPin() страницы отправляет введённый PIN на сервер (action "login");
      сервер сверяет его со своим свойством PANEL_PIN и выдаёт токен на несколько дней;
   2) токен хранится в этом браузере (localStorage) и сам дописывается к каждому
      запросу к серверу: в адрес GET (&_auth=...) и в тело POST ("_auth").
   В коде страниц PIN больше нет (CFG.PIN = null): если этот файл не загрузился,
   войти нельзя — доступ не открывается по ошибке.
   Подключать в <head> каждой панели ДО её основного скрипта. */
(function (g) {
  var KEY = "operbaza.panelAuth.v1";
  var API_RE = /^https:\/\/script\.google(usercontent)?\.com\/macros\//;
  var origFetch = g.fetch ? g.fetch.bind(g) : null;

  function read() {
    try {
      var o = JSON.parse(g.localStorage.getItem(KEY) || "null");
      if (o && o.t && o.exp > Date.now()) return o;
    } catch (e) {}
    return null;
  }
  function token() { var o = read(); return o ? o.t : ""; }
  function save(t, exp) { try { g.localStorage.setItem(KEY, JSON.stringify({ t: t, exp: exp })); } catch (e) {} }
  function clear() { try { g.localStorage.removeItem(KEY); } catch (e) {} }

  function isApi(url) { return typeof url === "string" && API_RE.test(url); }
  function addToUrl(url) {
    var t = token();
    if (!t || !isApi(url) || /[?&]_auth=/.test(url)) return url;
    return url + (url.indexOf("?") >= 0 ? "&" : "?") + "_auth=" + encodeURIComponent(t);
  }
  function addToBody(body) {
    var t = token();
    if (!t || typeof body !== "string" || body.charAt(0) !== "{") return body;
    try { var o = JSON.parse(body); if (o && typeof o === "object" && !o._auth) { o._auth = t; return JSON.stringify(o); } } catch (e) {}
    return body;
  }

  function apiUrl() {
    try { if (typeof CFG !== "undefined" && CFG && CFG.SHEET_URL) return CFG.SHEET_URL; } catch (e) {}
    try { if (typeof SHEET_URL !== "undefined" && SHEET_URL) return SHEET_URL; } catch (e) {}   // dsk1-dashboard.html
    return "";
  }

  // PIN -> сервер. Ответ: { ok:true } или { ok:false, error:"..." }.
  function login(pin) {
    var url = apiUrl();
    if (!url || !origFetch) return Promise.resolve({ ok: false, error: "Нет адреса сервера" });
    return origFetch(url, { method: "POST", body: JSON.stringify({ action: "login", pin: String(pin || "") }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok && j.token) { save(j.token, Number(j.expires) || (Date.now() + 86400000)); return { ok: true }; }
        clear();
        return { ok: false, error: (j && j.error) || "Неверный PIN-код" };
      })
      .catch(function () { return { ok: false, error: "Нет связи с сервером. Попробуйте ещё раз." }; });
  }

  if (origFetch) {
    g.fetch = function (input, init) {
      try {
        if (typeof input === "string" && isApi(input)) {
          var method = String((init && init.method) || "GET").toUpperCase();
          if (method === "GET") input = addToUrl(input);
          else if (init && init.body !== undefined) init = Object.assign({}, init, { body: addToBody(init.body) });
        }
      } catch (e) {}
      return origFetch(input, init);
    };
  }

  // Панели, которые сами пускают без PIN в пределах вкладки (bvr-panel, dispatcher-mass),
  // без действующего пропуска должны снова спросить PIN — иначе запросы уйдут без токена.
  if (!token()) {
    try { g.sessionStorage.removeItem("bvr.pin"); g.sessionStorage.removeItem("dispMassAuth"); } catch (e) {}
  }

  g.PanelAuth = { token: token, login: login, logout: clear, addToUrl: addToUrl, has: function () { return !!token(); } };

  // Обёртки над функциями страницы — когда её скрипты уже выполнены.
  function wrapPage() {
    // JSONP (instructor.html): адрес тоже получает токен.
    if (typeof g.jsonpFetch === "function" && !g.jsonpFetch.__auth) {
      var j0 = g.jsonpFetch;
      g.jsonpFetch = function (url) { var a = Array.prototype.slice.call(arguments); a[0] = addToUrl(url); return j0.apply(this, a); };
      g.jsonpFetch.__auth = true;
    }
    if (typeof g.logout === "function" && !g.logout.__auth) {
      var l0 = g.logout;
      g.logout = function () { clear(); return l0.apply(this, arguments); };
      g.logout.__auth = true;
    }
    if (typeof g.checkPin === "function" && !g.checkPin.__auth) {
      var c0 = g.checkPin, busy = false;
      g.checkPin = function () {
        var self = this, args = arguments;
        var inp = document.getElementById("pinInput");
        var err = document.getElementById("loginErr");
        var val = inp ? inp.value : "";
        if (busy) return;
        var hasCfg = false;
        try { hasCfg = typeof CFG !== "undefined" && !!CFG; } catch (e) {}
        if (!val || !hasCfg) return c0.apply(self, args);   // CFG.PIN = null -> страница покажет «Неверный PIN»
        busy = true;
        if (err) { err.dataset.text0 = err.dataset.text0 || err.textContent; }
        return login(val).then(function (res) {
          busy = false;
          if (err && err.dataset.text0) err.textContent = res.ok ? err.dataset.text0 : (res.error || err.dataset.text0);
          if (inp) inp.value = val;
          CFG.PIN = res.ok ? val : null;
          try { return c0.apply(self, args); } finally { CFG.PIN = null; }
        });
      };
      g.checkPin.__auth = true;
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wrapPage);
  else wrapPage();
  g.addEventListener("load", wrapPage);
})(window);
