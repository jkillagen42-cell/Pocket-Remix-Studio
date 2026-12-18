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
/// AVAudioSession activation, download filename hints, Share sheet payloads
/// and the remote-command invoker used by NowPlayingController.
final class NativeBridge: NSObject, WKScriptMessageHandler {
    private struct PendingShare {
        let filename: String
        var data: Data
    }

    weak var webView: WKWebView?
    var presentShare: ((URL) -> Void)?
    private let audioSession: AudioSessionController
    private let nowPlaying: NowPlayingController
    private let downloadNames: DownloadNameQueue
    private var pendingShares: [String: PendingShare] = [:]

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
        } else if type == "shareBegin" {
            let id = body["id"] as? String ?? ""
            guard !id.isEmpty else { return }
            let filename = ExportNameSanitizer.clean(body["filename"] as? String ?? "")
            pendingShares[id] = PendingShare(filename: filename, data: Data())
        } else if type == "shareChunk" {
            let id = body["id"] as? String ?? ""
            guard !id.isEmpty, let encoded = body["data"] as? String,
                  let chunk = Data(base64Encoded: encoded, options: .ignoreUnknownCharacters),
                  var pending = pendingShares[id] else { return }
            pending.data.append(chunk)
            pendingShares[id] = pending
        } else if type == "shareEnd" {
            let id = body["id"] as? String ?? ""
            guard !id.isEmpty, let pending = pendingShares.removeValue(forKey: id), !pending.data.isEmpty else { return }
            presentSharedFile(named: pending.filename, data: pending.data)
        } else if type == "shareCancel" {
            let id = body["id"] as? String ?? ""
            if !id.isEmpty { pendingShares.removeValue(forKey: id) }
        }
    }

    private func presentSharedFile(named rawName: String, data: Data) {
        let name = rawName.isEmpty ? "Pocket Remix Share" : rawName
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("Pocket Remix Share", isDirectory: true)
        let url = folder.appendingPathComponent(name)
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            do {
                let fm = FileManager.default
                try? fm.removeItem(at: folder)
                try fm.createDirectory(at: folder, withIntermediateDirectories: true)
                try data.write(to: url, options: .atomic)
                DispatchQueue.main.async { self?.presentShare?(url) }
            } catch {
                // If the temporary file cannot be written there is nothing to present.
            }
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
