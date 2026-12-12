(function () {
  var url = (typeof $request !== "undefined" && $request && $request.url) || "";
  var body = (typeof $response !== "undefined" && $response && $response.body) || "";
  var host = (url.split("/")[2] || "unknown").split(":")[0];
  var e = { t: Date.now(), url: url.slice(0, 220), size: body.length };
  var names = [];
  var paths = [];
  try {
    var o = JSON.parse(body);
    e.top = Object.keys(o).slice(0, 30);
    (function walk(v, p, d) {
      if (d > 7 || v === null || typeof v !== "object") return;
      if (Array.isArray(v)) {
        v.slice(0, 25).forEach(function (x, i) { walk(x, p + "[" + i + "]", d + 1); });
        return;
      }
      paths.push(p);
      ["name", "tabName", "moduleName", "pageName", "title", "bizId", "type"].forEach(function (k) {
        if (typeof v[k] === "string" && v[k]) names.push(p + "." + k + "=" + v[k].slice(0, 44));
      });
      Object.keys(v).forEach(function (k) { walk(v[k], p + "." + k, d + 1); });
    })(o, "r", 0);
  } catch (err) {
    e.err = String(err).slice(0, 80);
  }
  e.names = names.slice(0, 260);
  e.paths = paths.slice(0, 260);

  var key = "mt_diag_h_" + host.replace(/[^a-z0-9]/gi, "_");
  $persistentStore.write(JSON.stringify(e), key);

  var idx = [];
  try { idx = JSON.parse($persistentStore.read("mt_diag_idx") || "[]"); } catch (x) { idx = []; }
  if (idx.indexOf(key) < 0) {
    idx.push(key);
    $persistentStore.write(JSON.stringify(idx.slice(-40)), "mt_diag_idx");
  }
  $done({});
})();
