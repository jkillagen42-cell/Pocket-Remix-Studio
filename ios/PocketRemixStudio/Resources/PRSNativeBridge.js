/*
 * Injected at document start by the native iOS WKWebView shell.
 * Exposes the low-level host bridge; js/ios-bridge.js builds the app-facing
 * Now Playing, remote command, download-name and Web-MIDI-like Core MIDI shims.
 */
(function () {
  if (window.prsNative && window.prsNativeMidi) return;
  var listeners = [];
  window.prsNative = {
    isNative: true,
    platform: 'ios',
    bridgeVersion: 1,
    appVersion: '__PRS_APP_VERSION__',
    setNowPlaying: function (info) {
      try {
        window.webkit.messageHandlers.prsNative.postMessage({ type: 'nowPlaying', payload: info || {} });
      } catch (_) { /* ignore */ }
    },
    beginDownload: function (filename) {
      try {
        window.webkit.messageHandlers.prsNative.postMessage({ type: 'download', filename: String(filename || '') });
      } catch (_) { /* ignore */ }
    },
    onRemoteCommand: function (handler) {
      if (typeof handler !== 'function') return function () {};
      listeners.push(handler);
      return function () { listeners = listeners.filter(function (h) { return h !== handler; }); };
    },
    _emitRemoteCommand: function (command, value) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](command, value); } catch (err) { console.error('prsNative remote command', err); }
      }
    }
  };

  var pending = {};
  var nextId = 1;
  window.prsNativeMidi = {
    available: true,
    list: function () {
      return new Promise(function (resolve, reject) {
        var id = nextId++;
        pending[id] = { resolve: resolve, reject: reject };
        try {
          window.webkit.messageHandlers.prsCoreMidi.postMessage({ type: 'list', id: id });
        } catch (err) {
          delete pending[id];
          reject(err);
        }
      });
    },
    send: function (outputId, bytes) {
      try {
        window.webkit.messageHandlers.prsCoreMidi.postMessage({
          type: 'send', outputId: String(outputId || ''), bytes: Array.from(bytes || [])
        });
        return true;
      } catch (_) { return false; }
    },
    __resolveList: function (id, data) {
      var p = pending[id];
      if (!p) return;
      delete pending[id];
      p.resolve(data || { inputs: [], outputs: [] });
    },
    __rejectList: function (id, message) {
      var p = pending[id];
      if (!p) return;
      delete pending[id];
      p.reject(new Error(message || 'Core MIDI unavailable'));
    },
    __midiMessage: function (inputId, bytes) {
      if (typeof window.prsNativeMidi.onMessage === 'function') {
        window.prsNativeMidi.onMessage(String(inputId || ''), bytes || []);
      }
    },
    __stateChanged: function () {
      if (typeof window.prsNativeMidi.onStateChanged === 'function') {
        window.prsNativeMidi.onStateChanged();
      }
    }
  };
})();
