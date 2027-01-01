import Foundation

/// All answers and rotas, in one private file on this device. Typing saves on every key,
/// so writes are gathered for a moment and done off the main thread.
final class Store {
    static let shared = Store()

    /// Called on the main thread when saving starts or stops working.
    var onHealth: ((Bool) -> Void)?

    private let file: URL
    private let worker = DispatchQueue(label: "rota.store")
    private let lock = NSLock()
    private var waiting: String?
    private var latest: String?
    private var readFailed = false
    private var healthy = true // worker only

    private init() {
        var folder = URL.applicationSupportDirectory.appending(path: "Rota", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // Names stay on this device: keep them out of iCloud and computer backups, as the app promises.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        file = folder.appending(path: "rota.json")
        #if targetEnvironment(simulator)
        // UI tests start from a known state. Not part of builds for real devices.
        if let state = ProcessInfo.processInfo.environment["ROTA_STATE"] {
            try? Data(state.utf8).write(to: file, options: .atomic)
        }
        #endif
    }

    func read() -> String {
        lock.lock(); defer { lock.unlock() }
        if let latest { return latest }
        guard FileManager.default.fileExists(atPath: file.path) else { return "" }
        do {
            return String(decoding: try Data(contentsOf: file), as: UTF8.self)
        } catch {
            // Never let an empty start overwrite rotas that are there but could not be read.
            readFailed = true
            return ""
        }
    }

    var canSave: Bool { lock.lock(); defer { lock.unlock() }; return !readFailed }

    func write(_ text: String) {
        lock.lock()
        if readFailed { lock.unlock(); return }
        let first = waiting == nil
        waiting = text
        latest = text
        lock.unlock()
        if first { worker.asyncAfter(deadline: .now() + 0.25) { self.drain() } }
    }

    func flush() { worker.sync { self.drain() } }

    private func drain() {
        lock.lock()
        let text = waiting
        waiting = nil
        lock.unlock()
        guard let text else { return }
        let ok = (try? Data(text.utf8).write(to: file, options: .atomic)) != nil
        if ok != healthy {
            healthy = ok
            DispatchQueue.main.async { self.onHealth?(ok) }
        }
    }
}
