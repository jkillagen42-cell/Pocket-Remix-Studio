import CoreMIDI
import Foundation
import WebKit

/// Retains the Core MIDI source identifier passed to MIDIPortConnectSource.
private final class MidiSourceBox {
    let inputId: String
    init(_ inputId: String) { self.inputId = inputId }
}

/// Native Core MIDI fallback for the iOS shell. It lists Core MIDI sources and
/// destinations, forwards incoming messages to the Web MIDI-like JS shim and
/// sends outgoing MIDI Out feedback/clock bytes to the selected destination.
final class CoreMidiBridge: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?
    private var client = MIDIClientRef()
    private var inputPort = MIDIPortRef()
    private var outputPort = MIDIPortRef()
    private var started = false
    private var connectedSources: [MIDIEndpointRef] = []
    private var destinationById: [String: MIDIEndpointRef] = [:]
    private var sourceBoxes: [MidiSourceBox] = []

    func start() {
        guard !started else { return }
        started = true
        let status = MIDIClientCreateWithBlock("Pocket Remix Studio" as CFString, &client) { [weak self] notification in
            let kind = notification.pointee.messageID
            if kind == .msgSetupChanged || kind == .msgObjectAdded || kind == .msgObjectRemoved {
                DispatchQueue.main.async { [weak self] in
                    self?.refreshEndpoints()
                    self?.notifyStateChanged()
                }
            }
        }
        guard status == noErr else {
            started = false
            client = 0
            return
        }
        let inStatus = MIDIInputPortCreateWithBlock(client, "Pocket Remix In" as CFString, &inputPort) { [weak self] packetList, sourceRefCon in
            guard let self = self, let refCon = sourceRefCon else { return }
            let box = Unmanaged<MidiSourceBox>.fromOpaque(refCon).takeUnretainedValue()
            let inputId = box.inputId
            let packets = CoreMidiBridge.packetBytes(from: packetList)
            guard !packets.isEmpty else { return }
            DispatchQueue.main.async { [weak self] in
                self?.forward(inputId: inputId, packets: packets)
            }
        }
        if inStatus != noErr {
            inputPort = 0
        }
        _ = MIDIOutputPortCreate(client, "Pocket Remix Out" as CFString, &outputPort)
        refreshEndpoints()
    }

    // MARK: - Endpoint discovery

    private static func uniqueId(_ endpoint: MIDIEndpointRef) -> Int32 {
        var value: Int32 = 0
        if MIDIObjectGetIntegerProperty(endpoint, kMIDIPropertyUniqueID, &value) == noErr {
            return value
        }
        return Int32(bitPattern: endpoint)
    }

    private static func stringProperty(_ endpoint: MIDIEndpointRef, _ key: CFString) -> String {
        var value: Unmanaged<CFString>?
        if MIDIObjectGetStringProperty(endpoint, key, &value) == noErr, let value = value {
            return value.takeRetainedValue() as String
        }
        return ""
    }

    private static func displayName(_ endpoint: MIDIEndpointRef) -> String {
        var name = stringProperty(endpoint, kMIDIPropertyDisplayName)
        if name.isEmpty { name = stringProperty(endpoint, kMIDIPropertyName) }
        return name
    }

    private func refreshEndpoints() {
        guard started, client != 0 else { return }
        let sourceCount = MIDIGetNumberOfSources()
        var seenSources = Set<MIDIEndpointRef>()
        if inputPort != 0 {
            for index in 0..<sourceCount {
                let endpoint = MIDIGetSource(index)
                guard endpoint != 0 else { continue }
                seenSources.insert(endpoint)
                if connectedSources.contains(endpoint) { continue }
                let inputId = "coremidi:in:\(CoreMidiBridge.uniqueId(endpoint))"
                let box = MidiSourceBox(inputId)
                sourceBoxes.append(box)
                let refCon = Unmanaged.passUnretained(box).toOpaque()
                if MIDIPortConnectSource(inputPort, endpoint, refCon) == noErr {
                    connectedSources.append(endpoint)
                }
            }
            for endpoint in connectedSources where !seenSources.contains(endpoint) {
                MIDIPortDisconnectSource(inputPort, endpoint)
            }
            connectedSources = connectedSources.filter { seenSources.contains($0) }
        }
        var destinations: [String: MIDIEndpointRef] = [:]
        let destinationCount = MIDIGetNumberOfDestinations()
        for index in 0..<destinationCount {
            let endpoint = MIDIGetDestination(index)
            guard endpoint != 0 else { continue }
            destinations["coremidi:out:\(CoreMidiBridge.uniqueId(endpoint))"] = endpoint
        }
        destinationById = destinations
    }

    private func listPayload() -> [String: Any] {
        var inputs: [[String: Any]] = []
        let sourceCount = MIDIGetNumberOfSources()
        for index in 0..<sourceCount {
            let endpoint = MIDIGetSource(index)
            guard endpoint != 0 else { continue }
            let id = "coremidi:in:\(CoreMidiBridge.uniqueId(endpoint))"
            let name = CoreMidiBridge.displayName(endpoint)
            let manufacturer = CoreMidiBridge.stringProperty(endpoint, kMIDIPropertyManufacturer)
            inputs.append([
                "id": id,
                "name": name.isEmpty ? "Core MIDI input" : name,
                "manufacturer": manufacturer,
                "state": "connected",
                "connection": "open"
            ])
        }
        var outputs: [[String: Any]] = []
        let destinationCount = MIDIGetNumberOfDestinations()
        for index in 0..<destinationCount {
            let endpoint = MIDIGetDestination(index)
            guard endpoint != 0 else { continue }
            let id = "coremidi:out:\(CoreMidiBridge.uniqueId(endpoint))"
            let name = CoreMidiBridge.displayName(endpoint)
            let manufacturer = CoreMidiBridge.stringProperty(endpoint, kMIDIPropertyManufacturer)
            outputs.append([
                "id": id,
                "name": name.isEmpty ? "Core MIDI output" : name,
                "manufacturer": manufacturer,
                "state": "connected",
                "connection": "open"
            ])
        }
        return ["inputs": inputs, "outputs": outputs]
    }

    // MARK: - Incoming MIDI

    private static func packetBytes(from packetListPtr: UnsafePointer<MIDIPacketList>) -> [[UInt8]] {
        var result: [[UInt8]] = []
        let list = packetListPtr.pointee
        var packet = list.packet
        for _ in 0..<Int(list.numPackets) {
            let length = Int(packet.length)
            if length > 0 {
                let bytes = withUnsafeBytes(of: packet.data) { raw -> [UInt8] in
                    Array(raw.prefix(length))
                }
                result.append(bytes)
            }
            packet = MIDIPacketNext(&packet).pointee
        }
        return result
    }

    private func forward(inputId: String, packets: [[UInt8]]) {
        for bytes in packets {
            guard let data = try? JSONSerialization.data(withJSONObject: bytes, options: []),
                  let json = String(data: data, encoding: .utf8),
                  let inputJSON = try? JSONSerialization.data(withJSONObject: [inputId], options: []),
                  let inputArray = String(data: inputJSON, encoding: .utf8) else { continue }
            let inputLiteral = String(inputArray.dropFirst().dropLast())
            let js = "window.prsNativeMidi && window.prsNativeMidi.__midiMessage && window.prsNativeMidi.__midiMessage(\(inputLiteral), \(json));"
            webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func notifyStateChanged() {
        webView?.evaluateJavaScript(
            "window.prsNativeMidi && window.prsNativeMidi.__stateChanged && window.prsNativeMidi.__stateChanged();",
            completionHandler: nil
        )
    }

    // MARK: - Outgoing MIDI

    private func send(outputId: String, bytes: [UInt8]) {
        guard let endpoint = destinationById[outputId], outputPort != 0 else { return }
        guard bytes.count <= 256 else { return }
        var list = MIDIPacketList()
        let packet = MIDIPacketListInit(&list)
        let added = bytes.withUnsafeBufferPointer { buffer -> UnsafeMutablePointer<MIDIPacket>? in
            guard let base = buffer.baseAddress else { return packet }
            return MIDIPacketListAdd(&list, MemoryLayout<MIDIPacketList>.size, packet, 0, buffer.count, base)
        }
        guard added != nil else { return }
        MIDISend(outputPort, endpoint, &list)
    }

    // MARK: - JS bridge

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "prsCoreMidi", let body = message.body as? [String: Any] else { return }
        let type = body["type"] as? String ?? ""
        if type == "list" {
            let id = (body["id"] as? NSNumber)?.intValue ?? (body["id"] as? Int) ?? 0
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                if !self.started { self.start() }
                self.refreshEndpoints()
                let payload = self.listPayload()
                guard let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
                      let json = String(data: data, encoding: .utf8) else {
                    self.rejectList(id, message: "Core MIDI list failed")
                    return
                }
                let js = "window.prsNativeMidi && window.prsNativeMidi.__resolveList && window.prsNativeMidi.__resolveList(\(id), \(json));"
                self.webView?.evaluateJavaScript(js, completionHandler: nil)
            }
        } else if type == "send" {
            let outputId = body["outputId"] as? String ?? ""
            let raw = body["bytes"] as? [Any] ?? []
            let bytes: [UInt8] = raw.compactMap { item in
                if let number = item as? NSNumber { return UInt8(truncatingIfNeeded: number.intValue) }
                if let value = item as? Int { return UInt8(truncatingIfNeeded: value) }
                return nil
            }
            guard !bytes.isEmpty else { return }
            DispatchQueue.main.async { [weak self] in
                self?.send(outputId: outputId, bytes: bytes)
            }
        }
    }

    private func rejectList(_ id: Int, message: String) {
        let safe = message.replacingOccurrences(of: "'", with: "")
        let js = "window.prsNativeMidi && window.prsNativeMidi.__rejectList && window.prsNativeMidi.__rejectList(\(id), '\(safe)');"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }
}
