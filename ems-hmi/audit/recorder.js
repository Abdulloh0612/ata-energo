/* Запись сессии в интерфейсе EMS-шлюза (вставляется nginx на ems.ataenergo.kg для записываемых логинов).
   Пишет события rrweb (изменения страницы, клики, ввод без паролей) и отправляет их на /~audit/rec пачками.
   Одна вкладка браузера = одна сессия (id в sessionStorage), переходы между страницами продолжают её. */
(function () {
  if (window.__emsRec) return;
  window.__emsRec = 1;
  try { if (window.top !== window && window.top.__emsRec) return; } catch (e) {}  // iframe пишет верхнее окно

  var rec = window.rrwebRecord;
  if (!rec || !rec.record) return;

  function rid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }
  var store = {};
  try { store = window.sessionStorage; } catch (e) {}
  var sid = store.emsRecSid || (store.emsRecSid = rid());
  var seq = +(store.emsRecSeq || 0);
  function nextSeq() { var s = seq++; try { store.emsRecSeq = String(seq); } catch (e) {} return s; }

  var buf = [], size = 0, timer = null;
  var URL_ = "/~audit/rec";

  function gzip(text) {
    if (!window.CompressionStream) return Promise.resolve(null);
    var cs = new CompressionStream("gzip");
    var stream = new Blob([text]).stream().pipeThrough(cs);
    return new Response(stream).blob();
  }
  function post(events, sync) {
    var s = nextSeq(), text = JSON.stringify(events);
    var u = URL_ + "?sid=" + encodeURIComponent(sid) + "&seq=" + s;
    if (sync) {  // уход со страницы: без сжатия, через sendBeacon
      if (navigator.sendBeacon && navigator.sendBeacon(u, new Blob([text], { type: "application/json" }))) return;
      try { fetch(u, { method: "POST", body: text, keepalive: true, credentials: "same-origin", headers: { "Content-Type": "application/json" } }); } catch (e) {}
      return;
    }
    gzip(text).then(function (gz) {
      var body = gz || text, uu = gz ? u + "&gz=1" : u;
      var attempt = function (n) {
        fetch(uu, { method: "POST", body: body, credentials: "same-origin", headers: { "Content-Type": gz ? "application/octet-stream" : "application/json" } })
          .then(function (r) { if (!r.ok && r.status >= 500 && n < 3) setTimeout(function () { attempt(n + 1); }, 3000 * (n + 1)); })
          .catch(function () { if (n < 3) setTimeout(function () { attempt(n + 1); }, 3000 * (n + 1)); });
      };
      attempt(0);
    });
  }
  function flush(sync) {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!buf.length) return;
    var b = buf; buf = []; size = 0;
    post(b, sync);
  }

  rec.record({
    emit: function (ev) {
      buf.push(ev);
      size += 1;
      if (size >= 300) flush(false);
      else if (!timer) timer = setTimeout(function () { flush(false); }, 5000);
    },
    // «низкое качество»: реже пишем движение мыши и прокрутку, ввод — только итоговое значение
    sampling: { mousemove: 300, scroll: 300, media: 1000, input: "last" },
    maskAllInputs: false,
    maskInputOptions: { password: true },
    recordCanvas: false,
    collectFonts: false,
    inlineImages: false,
    checkoutEveryNms: 10 * 60 * 1000
  });

  window.addEventListener("pagehide", function () { flush(true); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(true); });
})();
