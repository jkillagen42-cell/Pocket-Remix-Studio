import Foundation
import MediaPlayer

/// Publishes the loaded track, transport state and position to the iOS Now
/// Playing centre and routes lock-screen/Control Centre commands back to the
/// web audio engine through the native bridge.
final class NowPlayingController {
    var onCommand: ((String, Double) -> Void)?

    init() {
        configureRemoteCommands()
    }

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.nextTrackCommand.isEnabled = false
        center.previousTrackCommand.isEnabled = false
        center.seekForwardCommand.isEnabled = false
        center.seekBackwardCommand.isEnabled = false

        center.playCommand.isEnabled = true
        center.playCommand.addTarget { [weak self] _ in
            self?.emit("play", 0)
            return .success
        }
        center.pauseCommand.isEnabled = true
        center.pauseCommand.addTarget { [weak self] _ in
            self?.emit("pause", 0)
            return .success
        }
        center.togglePlayPauseCommand.isEnabled = true
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            self?.emit("togglePlayPause", 0)
            return .success
        }
        center.stopCommand.isEnabled = true
        center.stopCommand.addTarget { [weak self] _ in
            self?.emit("stop", 0)
            return .success
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let change = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self?.emit("seek", change.positionTime)
            return .success
        }
    }

    private func emit(_ command: String, _ value: Double) {
        onCommand?(command, value)
    }

    private func flag(_ payload: [String: Any], _ key: String) -> Bool {
        if let number = payload[key] as? NSNumber { return number.boolValue }
        if let value = payload[key] as? Bool { return value }
        return false
    }

    private func number(_ payload: [String: Any], _ key: String) -> Double {
        if let number = payload[key] as? NSNumber { return number.doubleValue }
        if let value = payload[key] as? Double { return value }
        return 0
    }

    private func text(_ payload: [String: Any], _ key: String) -> String {
        if let value = payload[key] as? String { return value }
        return ""
    }

    func update(payload: [String: Any]) {
        guard flag(payload, "active") else {
            clear()
            return
        }
        let playing = flag(payload, "playing")
        let title = text(payload, "title")
        let artist = text(payload, "artist")
        let album = text(payload, "album")
        let duration = max(0, number(payload, "duration"))
        var elapsed = max(0, number(payload, "elapsed"))
        if duration > 0 { elapsed = min(elapsed, duration) }
        let rate = max(0, number(payload, "rate"))
        let info: [String: Any] = [
            MPMediaItemPropertyTitle: title.isEmpty ? "Pocket Remix Studio" : title,
            MPMediaItemPropertyArtist: artist.isEmpty ? "Pocket Remix Studio" : artist,
            MPMediaItemPropertyAlbumTitle: album.isEmpty ? "Pocket Remix Studio" : album,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: elapsed,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? (rate > 0 ? rate : 1) : 0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: 1,
            MPNowPlayingInfoPropertyIsLiveStream: false,
            MPMediaItemPropertyMediaType: MPMediaType.music.rawValue
        ]
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPNowPlayingInfoCenter.default().playbackState = playing ? .playing : .paused
    }

    func clear() {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        MPNowPlayingInfoCenter.default().playbackState = .stopped
    }
}
