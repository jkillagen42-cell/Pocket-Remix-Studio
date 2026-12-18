import Foundation
import WebKit
import UniformTypeIdentifiers

/// Serves the bundled PWA at prs://app/... so ES modules, AudioWorklets and
/// relative fetches load from a stable local origin inside WKWebView without a
/// network connection. The web assets are copied from the repository root by
/// the Xcode resource folder references.
final class WebSchemeHandler: NSObject, WKURLSchemeHandler {
    private let resourceRoot: URL
    private let mimeTypes: [String: String] = [
        "html": "text/html",
        "htm": "text/html",
        "js": "text/javascript",
        "mjs": "text/javascript",
        "css": "text/css",
        "json": "application/json",
        "webmanifest": "application/manifest+json",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "svg": "image/svg+xml",
        "ico": "image/x-icon",
        "wav": "audio/wav",
        "mp3": "audio/mpeg",
        "txt": "text/plain",
        "wasm": "application/wasm"
    ]

    override init() {
        let bundleRoot = Bundle.main.resourceURL ?? URL(fileURLWithPath: Bundle.main.bundlePath)
        self.resourceRoot = bundleRoot.standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let decoded = path.removingPercentEncoding ?? path
        let relative = decoded.hasPrefix("/") ? String(decoded.dropFirst()) : decoded
        if relative.isEmpty || relative.contains("..") || relative.hasPrefix("~") {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let fileURL = resourceRoot.appendingPathComponent(relative).standardizedFileURL
        let rootPath = resourceRoot.path.hasSuffix("/") ? resourceRoot.path : resourceRoot.path + "/"
        guard fileURL.path.hasPrefix(rootPath) else {
            urlSchemeTask.didFailWithError(URLError(.noPermissionsToReadFile))
            return
        }
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDirectory), !isDirectory.boolValue else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        do {
            let data = try Data(contentsOf: fileURL, options: [.mappedIfSafe])
            let ext = fileURL.pathExtension.lowercased()
            let mime = mimeTypes[ext] ?? UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
            let response = URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: nil)
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } catch {
            urlSchemeTask.didFailWithError(error)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // File reads are synchronous; there is nothing to cancel.
    }
}
