import Combine
import UIKit
import WebKit

/// Owns the WKWebView and the native services behind it: the local prs:// app
/// scheme, background audio session, Now Playing, Files exports and Core MIDI.
final class WebAppHost: NSObject, ObservableObject {
    let webView: WKWebView
    private let schemeHandler: WebSchemeHandler
    private let nativeBridge: NativeBridge
    private let coreMidi: CoreMidiBridge
    private let audioSession: AudioSessionController
    private let nowPlaying: NowPlayingController
    private let downloadNames: DownloadNameQueue
    private let exportsFolder: URL

    override init() {
        let fileManager = FileManager.default
        let documents = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
        let exports = documents.appendingPathComponent("Exports", isDirectory: true)
        try? fileManager.createDirectory(at: exports, withIntermediateDirectories: true)
        self.exportsFolder = exports

        let audio = AudioSessionController()
        let nowPlaying = NowPlayingController()
        let coreMidi = CoreMidiBridge()
        let scheme = WebSchemeHandler()
        let names = DownloadNameQueue()
        let bridge = NativeBridge(audioSession: audio, nowPlaying: nowPlaying, downloadNames: names)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(scheme, forURLScheme: "prs")
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let appVersion = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? ""
        if let script = NativeBridge.makeUserScript(version: appVersion) {
            config.userContentController.addUserScript(script)
        }
        config.userContentController.add(bridge, name: "prsNative")
        config.userContentController.add(coreMidi, name: "prsCoreMidi")

        let webView = WKWebView(frame: .zero, configuration: config)
        self.audioSession = audio
        self.nowPlaying = nowPlaying
        self.coreMidi = coreMidi
        self.schemeHandler = scheme
        self.downloadNames = names
        self.nativeBridge = bridge
        self.webView = webView
        super.init()

        bridge.presentShare = { [weak self] url in
            self?.presentShareSheet(for: url)
        }
        bridge.webView = webView
        coreMidi.webView = webView
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        let background = UIColor(red: 7 / 255, green: 9 / 255, blue: 13 / 255, alpha: 1)
        webView.backgroundColor = background
        webView.scrollView.backgroundColor = background
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false

        nowPlaying.onCommand = { [weak bridge] command, value in
            bridge?.sendRemoteCommand(command, value: value)
        }
        audio.onInterruptionBegan = { [weak bridge] in
            bridge?.sendRemoteCommand("pause")
        }
        audio.onInterruptionEndedResume = { [weak audio, weak bridge] in
            audio?.activate()
            bridge?.sendRemoteCommand("play")
        }
        audio.configure()
        coreMidi.start()
        loadWebApp()
    }

    private func loadWebApp() {
        guard let url = URL(string: "prs://app/index.html") else { return }
        webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30))
    }

    private func openExternally(_ url: URL) {
        let scheme = url.scheme?.lowercased() ?? ""
        guard ["http", "https", "mailto", "tel"].contains(scheme) else { return }
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
    }

    private func presentShareSheet(for url: URL) {
        guard let host = topViewController() else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = host.view
            popover.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        host.present(sheet, animated: true, completion: nil)
    }

    private func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap { $0.windows }
        let window = windows.first(where: { $0.isKeyWindow }) ?? windows.first
        var top = window?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }
}

extension WebAppHost: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url {
            let scheme = url.scheme?.lowercased() ?? ""
            if scheme != "prs" && scheme != "about" && scheme != "blob" && scheme != "data" {
                openExternally(url)
                decisionHandler(.cancel)
                return
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }
}

extension WebAppHost: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let hinted = downloadNames.pop()
        let raw = hinted ?? suggestedFilename
        var name = ExportNameSanitizer.clean(raw)
        if name.isEmpty { name = "Pocket Remix Export" }
        let nsName = name as NSString
        let ext = nsName.pathExtension
        let base = nsName.deletingPathExtension
        if base.isEmpty {
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.dateFormat = "yyyy-MM-dd-HHmmss"
            name = "Pocket Remix Export \(formatter.string(from: Date()))"
        }
        let finalName = name
        let finalExt = (finalName as NSString).pathExtension
        let finalBase = (finalName as NSString).deletingPathExtension
        var candidate = exportsFolder.appendingPathComponent(finalName)
        var index = 2
        while FileManager.default.fileExists(atPath: candidate.path) && index <= 500 {
            let nextName = finalExt.isEmpty ? "\(finalBase) \(index)" : "\(finalBase) \(index).\(finalExt)"
            candidate = exportsFolder.appendingPathComponent(nextName)
            index += 1
        }
        completionHandler(candidate)
    }

    func downloadDidFinish(_ download: WKDownload) {
        // Files sees Documents/Exports through UIFileSharingEnabled and
        // LSSupportsOpeningDocumentsInPlace in Info.plist.
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        // Keep the queue moving; the web app can generate another export.
    }
}

extension WebAppHost: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { openExternally(url) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard let host = topViewController() else { completionHandler(); return }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        host.present(alert, animated: true, completion: nil)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let host = topViewController() else { completionHandler(false); return }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        host.present(alert, animated: true, completion: nil)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard let host = topViewController() else { completionHandler(nil); return }
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { field in
            field.text = defaultText
            field.autocapitalizationType = .none
            field.autocorrectionType = .no
        }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in
            completionHandler(alert.textFields?.first?.text ?? defaultText ?? "")
        })
        host.present(alert, animated: true, completion: nil)
    }
}
