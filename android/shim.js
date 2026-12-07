/* Wird nur in der Android-App (WebView) eingebunden.
   Leitet Downloads und "Teilen" an die native App weiter, weil die WebView
   weder <a download> mit Blob-URLs noch navigator.share mit Dateien kann. */
(function () {
  'use strict';
  var bridge = window.AndroidBridge;
  if (!bridge) return;

  // Alle Dateien liegen bereits in der App – kein Service Worker nötig
  if (window.ServiceWorkerContainer) {
    ServiceWorkerContainer.prototype.register = function () {
      return Promise.reject(new Error('Service Worker in der App nicht nötig'));
    };
  }

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }

  function define(obj, name, fn) {
    try { Object.defineProperty(obj, name, { value: fn, configurable: true, writable: true }); }
    catch (e) { obj[name] = fn; }
  }

  define(navigator, 'canShare', function (data) {
    return !!(data && data.files && data.files.length);
  });

  define(navigator, 'share', function (data) {
    var files = Array.prototype.slice.call((data && data.files) || []);
    if (!files.length) return Promise.reject(new TypeError('Keine Dateien zum Teilen'));
    return Promise.all(files.map(function (f) {
      return toBase64(f).then(function (b64) {
        return { name: f.name, mime: f.type || 'application/octet-stream', data: b64 };
      });
    })).then(function (list) {
      bridge.shareFiles(JSON.stringify(list), (data && data.title) || '');
    });
  });

  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var href = this.href || '';
    if (this.hasAttribute('download') && href.indexOf('blob:') === 0) {
      var name = this.getAttribute('download') || 'datei';
      fetch(href)
        .then(function (r) { return r.blob(); })
        .then(function (b) {
          return toBase64(b).then(function (b64) {
            bridge.saveFile(name, b.type || 'application/octet-stream', b64);
          });
        })
        .catch(function (e) { alert('Speichern fehlgeschlagen: ' + e.message); });
      return;
    }
    return origClick.call(this);
  };
})();
