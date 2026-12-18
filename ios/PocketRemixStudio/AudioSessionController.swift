import AVFoundation
import Foundation

/// Configures the playback audio session and keeps it active while the web
/// studio is playing, including when the app is backgrounded or the screen is
/// locked. The target's Info.plist declares the audio background mode.
final class AudioSessionController {
    var onInterruptionBegan: (() -> Void)?
    var onInterruptionEndedResume: (() -> Void)?
    private var observers: [NSObjectProtocol] = []
    private var configured = false

    init() {
        let center = NotificationCenter.default
        observers.append(center.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            self?.handleInterruption(notification)
        })
        observers.append(center.addObserver(
            forName: AVAudioSession.mediaServicesWereResetNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.configure()
        })
    }

    deinit {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
    }

    func configure() {
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [])
            configured = true
        } catch {
            configured = false
        }
    }

    func activate() {
        if !configured { configure() }
        do {
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            // A call/interruption or another audio session can refuse immediate activation.
        }
    }

    func deactivate() {
        guard configured else { return }
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
        } catch {
            // The session may already be inactive or currently interrupted.
        }
    }

    private func handleInterruption(_ notification: Notification) {
        guard let info = notification.userInfo,
              let typeRaw = (info[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue,
              let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else { return }
        if type == .began {
            onInterruptionBegan?()
        } else if type == .ended {
            let optionsRaw = (info[AVAudioSessionInterruptionOptionKey] as? NSNumber)?.uintValue ?? 0
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsRaw)
            if options.contains(.shouldResume) {
                activate()
                onInterruptionEndedResume?()
            }
        }
    }
}
