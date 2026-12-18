import Foundation
import WebKit

/// Safely turns a suggested or app-generated name into a single file name.
enum ExportNameSanitizer {
    static func clean(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }
        let forbidden = CharacterSet(charactersIn: "/\\:\u{0000}")
        var name = trimmed.components(separatedBy: forbidden).filter { !$0.isEmpty }.joined(separator: "-")
        while name.contains("..") { name = name.replacingOccurrences(of: "..", with: ".") }
        if name.count > 140 { name = String(name.prefix(140)) }
        if name == "." || name == ".." { return "" }
        return name
    }
}

/// A small queue of download names supplied by downloadBlob() in the web app.
/// WKDownloadDelegate consumes the hint so blob exports keep meaningful names.
final class DownloadNameQueue {
    private var names: [String] = []
    private let lock = NSLock()

    func push(_ raw: String) {
        let name = ExportNameSanitizer.clean(raw)
        guard !name.isEmpty else { return }
        lock.lock()
        defer { lock.unlock() }
        names.append(name)
        if names.count > 24 { names.removeFirst(names.count - 24) }
    }

    func pop() -> String? {
        lock.lock()
        defer { lock.unlock() }
        guard !names.isEmpty else { return nil }
        return names.removeFirst()
    }
}

/// Handles the general prsNative script messages: Now Playing updates,
/// AVAudioSession activation and download filename hints. It also injects the
/// remote-command invoker used by Now PlayingController.
final class NativeBridge: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?
    private let audioSession: AudioSessionController
    private let nowPlaying: NowPlayingController
    private let downloadNames: DownloadNameQueue

    init(audioSession: AudioSessionController, nowPlaying: NowPlayingController, downloadNames: DownloadNameQueue) {
        self.audioSession = audioSession
        self.nowPlaying = nowPlaying
        self.downloadNames = downloadNames
    }

    static func makeUserScript(version: String) -> WKUserScript? {
        guard let url = Bundle.main.url(forResource: "PRSNativeBridge", withExtension: "js"),
              let raw = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        let escaped = version
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
        let source = raw.replacingOccurrences(of: "__PRS_APP_VERSION__", with: escaped)
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "prsNative", let body = message.body as? [String: Any] else { return }
        let type = body["type"] as? String ?? ""
        if type == "nowPlaying" {
            let payload = body["payload"] as? [String: Any] ?? [:]
            let active = (payload["active"] as? NSNumber)?.boolValue ?? (payload["active"] as? Bool) ?? false
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                // Keep the playback session active while a track is loaded
                // (including paused) so Lock Screen controls and resume stay
                // responsive; release it only when no track is loaded.
                if active {
                    self.audioSession.activate()
                } else {
                    self.audioSession.deactivate()
                }
                self.nowPlaying.update(payload: payload)
            }
        } else if type == "download" {
            downloadNames.push(body["filename"] as? String ?? "")
        }
    }

    func sendRemoteCommand(_ command: String, value: Double = 0) {
        let safe = command.replacingOccurrences(of: "'", with: "")
        let js = "window.prsNative && window.prsNative._emitRemoteCommand && window.prsNative._emitRemoteCommand('\(safe)', \(value));"
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}
