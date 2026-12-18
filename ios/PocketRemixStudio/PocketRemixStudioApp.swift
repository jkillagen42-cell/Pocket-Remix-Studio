import SwiftUI
import WebKit

/// Hosts the bundled PWA in a full-screen WKWebView. Safe-area padding stays
/// in the web CSS (viewport-fit=cover), matching the home-screen PWA layout.
struct WebAppView: UIViewRepresentable {
    @StateObject private var host = WebAppHost()

    func makeUIView(context: Context) -> WKWebView {
        host.webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        // The web app owns its layout; no SwiftUI state is pushed into the page.
    }
}

@main
struct PocketRemixStudioApp: App {
    var body: some Scene {
        WindowGroup {
            WebAppView()
                .background(Color(red: 7 / 255, green: 9 / 255, blue: 13 / 255))
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}
