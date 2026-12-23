/* Injected at document start by MainActivity, only on the bundled Notes origin.
   Android WebView has no downloads and no Web Share, so file saves and shares
   are handed to the Android shell. Nothing here talks to the network. */
(function () {
  "use strict";
  var bridge = window.SeclusaAndroid;
  if (!bridge) return;

  function readBase64(blob, done) {
    var fr = new FileReader();
    fr.onload = function () {
      var s = String(fr.result || "");
      var i = s.indexOf(",");
      if (i >= 0) done(s.slice(i + 1));
    };
    fr.readAsDataURL(blob);
  }

  var blobs = new Map();
  var createUrl = URL.createObjectURL;
  var revokeUrl = URL.revokeObjectURL;
  URL.createObjectURL = function (obj) {
    var url = createUrl.call(URL, obj);
    if (obj instanceof Blob) blobs.set(url, obj);
    return url;
  };
  URL.revokeObjectURL = function (url) {
    blobs.delete(url);
    return revokeUrl.call(URL, url);
  };

  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
    if (!a) return;
    var blob = blobs.get(a.href);
    if (!blob) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var name = a.download || "download";
    readBase64(blob, function (data) {
      bridge.postMessage(JSON.stringify({
        type: "save", name: name, mime: blob.type || "application/octet-stream", data: data,
      }));
    });
  }, true);

  if (typeof navigator.share !== "function") {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: function (data) {
        data = data || {};
        if (data.files && data.files.length) {
          var file = data.files[0];
          return new Promise(function (resolve) {
            readBase64(file, function (b64) {
              bridge.postMessage(JSON.stringify({
                type: "shareFile", name: file.name || "file",
                mime: file.type || "application/octet-stream", data: b64,
              }));
              resolve();
            });
          });
        }
        var text = [data.text, data.url].filter(Boolean).join("\n");
        bridge.postMessage(JSON.stringify({ type: "shareText", title: data.title || "", text: text }));
        return Promise.resolve();
      },
    });
  }
})();
