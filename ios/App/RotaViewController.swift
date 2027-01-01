import UIKit
import WebKit

/// Shows the rota screens from the app's own files and gives them storage, files and sharing.
final class RotaViewController: UIViewController {
    private var web: WKWebView!
    private let content = WKUserContentController()

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0x0D / 255, green: 0x0F / 255, blue: 0x11 / 255, alpha: 1)

        let setup = WKWebViewConfiguration()
        setup.setURLSchemeHandler(Pages(), forURLScheme: Pages.scheme)
        setup.userContentController = content
        let listener = Listener(self)
        for name in ["save", "file", "copy"] { content.add(listener, name: name) }

        web = WKWebView(frame: .zero, configuration: setup)
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = UIColor(named: "Page")
        web.scrollView.backgroundColor = UIColor(named: "Page")
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        // The page ends where the keyboard starts, so its buttons stay reachable while typing.
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])

        // Swiping in from the left edge closes a dialog or goes back a step.
        let back = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(goBack))
        back.edges = .left
        view.addGestureRecognizer(back)

        Store.shared.onHealth = { [weak self] ok in self?.run("window.rotaSaved = \(ok)") }
        start()
    }

    /// The saved state goes in before the page's own code runs, because the page reads it straight away.
    private func start() {
        let saved = Store.shared.read()
        let text = (try? JSONEncoder().encode(saved)).map { String(decoding: $0, as: UTF8.self) } ?? "\"\""
        content.removeAllUserScripts()
        content.addUserScript(WKUserScript(source: """
        (function () {
          var text = \(text), post = function (n, v) { window.webkit.messageHandlers[n].postMessage(v); };
          window.rotaSaved = \(Store.shared.canSave);
          window.RotaHost = {
            load: function () { return text; },
            save: function (t) { text = t; post('save', t); return window.rotaSaved; },
            copy: function (t) { post('copy', t); },
            file: function (name, data, how) { post('file', { name: name, data: data, how: how }); return ''; }
          };
        })();
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // An app's screen does not pinch or jump when a field is tapped.
        content.addUserScript(WKUserScript(source: """
        document.querySelector('meta[name=viewport]').content = 'width=device-width,initial-scale=1,maximum-scale=1';
        """, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        web.load(URLRequest(url: Pages.start))
    }

    private func run(_ code: String) { web.evaluateJavaScript(code, completionHandler: nil) }

    @objc private func goBack(_ swipe: UIScreenEdgePanGestureRecognizer) {
        if swipe.state == .began { run("window.appBack && window.appBack()") }
    }

    fileprivate func received(_ message: WKScriptMessage) {
        switch message.name {
        case "save":
            if let text = message.body as? String { Store.shared.write(text) }
        case "copy":
            if let text = message.body as? String { UIPasteboard.general.string = text }
        case "file":
            if let body = message.body as? [String: String], let name = body["name"], let data = body["data"] {
                offer(name, data, send: body["how"] == "send")
            }
        default: break
        }
    }

    private func offer(_ name: String, _ base64: String, send: Bool) {
        let safe = name.filter { $0.isLetter || $0.isNumber || " ._-".contains($0) }
        let folder = FileManager.default.temporaryDirectory.appending(path: "out", directoryHint: .isDirectory)
        let file = folder.appending(path: safe)
        do {
            try? FileManager.default.removeItem(at: folder)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            guard let data = Data(base64Encoded: base64) else { throw CocoaError(.fileWriteUnknown) }
            try data.write(to: file, options: .atomic)
        } catch {
            run("window.appSay && window.appSay('The file could not be made. Check the free space on your device.')")
            return
        }
        let sheet: UIViewController
        if send {
            sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            // iPad shows this as a bubble and needs to know where from
            sheet.popoverPresentationController?.sourceView = view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            sheet.popoverPresentationController?.permittedArrowDirections = []
        } else {
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            sheet = picker
        }
        present(sheet, animated: true)
    }
}

extension RotaViewController: UIDocumentPickerDelegate {
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        run("window.appSay && window.appSay('Saved')")
    }
}

extension RotaViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == Pages.scheme ? .allow : .cancel)
    }

    /// iOS may stop the page to free memory. Everything is saved, so it simply opens again where it was.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { start() }
}

/// Keeps the page from holding on to the view controller.
private final class Listener: NSObject, WKScriptMessageHandler {
    weak var owner: RotaViewController?
    init(_ owner: RotaViewController) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) { owner?.received(message) }
}

/// Serves the bundled files under a private address. Nothing here can reach a network.
private final class Pages: NSObject, WKURLSchemeHandler {
    static let scheme = "rota"
    static let start = URL(string: "rota://app/index.html")!
    private let root = Bundle.main.bundleURL.appending(path: "web", directoryHint: .isDirectory)

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, !url.path.contains(".."),
              let data = try? Data(contentsOf: root.appending(path: String(url.path.dropFirst()))) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "woff2": "font/woff2"]
        let headers = ["Content-Type": types[url.pathExtension] ?? "application/octet-stream", "Content-Length": "\(data.count)"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
