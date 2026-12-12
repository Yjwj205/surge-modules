(function () {
  var body = (typeof $response !== "undefined" && $response && $response.body) || "";
  var url = (typeof $request !== "undefined" && $request && $request.url) || "";
  var info = { url: url.slice(0, 180), size: body.length, t: Date.now() };
  var names = [];
  var paths = [];
  try {
    var o = JSON.parse(body);
    (function walk(v, p, d) {
      if (d > 8 || v === null || typeof v !== "object") return;
      if (Array.isArray(v)) {
        v.forEach(function (x, i) { walk(x, p + "[" + i + "]", d + 1); });
        return;
      }
      paths.push(p);
      ["name", "tabName", "moduleName", "pageName", "title", "bizId", "id", "type"].forEach(function (k) {
        if (typeof v[k] === "string" && v[k]) names.push(p + "." + k + "=" + v[k].slice(0, 48));
      });
      Object.keys(v).forEach(function (k) { walk(v[k], p + "." + k, d + 1); });
    })(o, "r", 0);
    info.topKeys = Object.keys(o).slice(0, 40);
  } catch (e) {
    info.err = String(e).slice(0, 120);
  }
  info.names = names.slice(0, 500);
  info.paths = paths.slice(0, 500);
  var key = "mt_diag_other";
  if (url.indexOf("usercenter") >= 0) key = "mt_diag_mine";
  else if (url.indexOf("shoppingCartEntry") >= 0) key = "mt_diag_cart";
  else if (url.indexOf("indexTab") >= 0) key = "mt_diag_home";
  $persistentStore.write(JSON.stringify(info), key);
  $done({});
})();
