(function () {
  var body = (typeof $response !== "undefined" && $response && $response.body) || "";
  var url = (typeof $request !== "undefined" && $request && $request.url) || "";
  var info = { url: url.slice(0, 180), size: body.length, top: [], tabNames: [], names: [] };
  var changed = false;

  function isAiTab(name) {
    var n = String(name || "").toLowerCase();
    return n.indexOf("xiaotuan") >= 0 || n.indexOf("\u5c0f\u56e2") >= 0 || n.indexOf("aigc") >= 0 || n.indexOf("ai_tab") >= 0;
  }

  try {
    var o = JSON.parse(body);
    info.top = Object.keys(o).slice(0, 25);
    var res = o && o.data && o.data.resource;
    if (res && Array.isArray(res.tabArea)) {
      info.tabNames = res.tabArea.map(function (t) { return (t && t.tabName) || ""; });
      var kept = res.tabArea.filter(function (t) { return !isAiTab(t && t.tabName); });
      if (kept.length !== res.tabArea.length) {
        res.tabArea = kept;
        changed = true;
      }
    }
    var names = [];
    (function walk(v, p, d) {
      if (d > 6 || v === null || typeof v !== "object") return;
      if (Array.isArray(v)) {
        v.slice(0, 18).forEach(function (x, i) { walk(x, p + "[" + i + "]", d + 1); });
        return;
      }
      ["name", "tabName", "moduleName", "pageName", "title"].forEach(function (k) {
        if (typeof v[k] === "string" && v[k]) names.push(p + "." + k + "=" + v[k].slice(0, 40));
      });
      Object.keys(v).forEach(function (k) { walk(v[k], p + "." + k, d + 1); });
    })(o, "r", 0);
    info.names = names.slice(0, 160);
  } catch (e) {
    info.err = String(e).slice(0, 80);
  }

  $persistentStore.write(JSON.stringify(info), "mt_home_dump");
  if (changed) {
    try {
      $done({ body: JSON.stringify(o) });
    } catch (e2) {
      $done({});
    }
  } else {
    $done({});
  }
})();
