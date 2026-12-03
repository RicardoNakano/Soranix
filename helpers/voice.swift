// Soranix voice helper for Mac (macOS 14.4 or newer), built by .github/workflows/build-mac-linux.yml.
// Prints "voice" while a voice chat app (Discord, TeamSpeak, Mumble, Teams...) plays sound, so
// Soranix can lower the music. It only measures how loud that app is; nothing is recorded.
// It quits with Soranix (when its input closes).
import CoreAudio
import Foundation

let apps = ["discord", "vesktop", "teamspeak", "mumble", "com.microsoft.teams", "zoom", "guilded", "im.riot", "slack", "skype"]
let system = AudioObjectID(kAudioObjectSystemObject)

func address(_ s: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: s, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}
func text(_ id: AudioObjectID, _ s: AudioObjectPropertySelector) -> String {
  var a = address(s), size = UInt32(MemoryLayout<CFString?>.size)
  var v: Unmanaged<CFString>? = nil
  guard AudioObjectGetPropertyData(id, &a, 0, nil, &size, &v) == noErr, let v else { return "" }
  return v.takeRetainedValue() as String
}
func processes() -> [AudioObjectID] {
  var a = address(kAudioHardwarePropertyProcessObjectList), size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(system, &a, 0, nil, &size) == noErr, size > 0 else { return [] }
  var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &a, 0, nil, &size, &ids) == noErr else { return [] }
  return ids
}
func outputUID() -> String {
  var a = address(kAudioHardwarePropertyDefaultOutputDevice), size = UInt32(MemoryLayout<AudioObjectID>.size)
  var id = AudioObjectID(0)
  guard AudioObjectGetPropertyData(system, &a, 0, nil, &size, &id) == noErr else { return "" }
  return text(id, kAudioDevicePropertyDeviceUID)
}

var tap = AudioObjectID(0), device = AudioObjectID(0)
var proc: AudioDeviceIOProcID? = nil
var listening: [AudioObjectID] = []
var listeningOn = "-"
var saidAt = DispatchTime.now().uptimeNanoseconds

func stop() {
  if device != 0 {
    if let p = proc { AudioDeviceStop(device, p); AudioDeviceDestroyIOProcID(device, p) }
    AudioHardwareDestroyAggregateDevice(device)
  }
  if tap != 0 { AudioHardwareDestroyProcessTap(tap) }
  tap = 0; device = 0; proc = nil
}
func note(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }
func start(_ ids: [AudioObjectID], _ out: String) {
  let d = CATapDescription(stereoMixdownOfProcesses: ids)
  d.isPrivate = true
  d.muteBehavior = .unmuted
  let tapped = AudioHardwareCreateProcessTap(d, &tap)
  guard tapped == noErr else { note("no tap: \(tapped)"); return stop() }
  let settings: [String: Any] = [
    kAudioAggregateDeviceNameKey: "Soranix voice", kAudioAggregateDeviceUIDKey: UUID().uuidString,
    kAudioAggregateDeviceIsPrivateKey: true, kAudioAggregateDeviceTapAutoStartKey: true,
    kAudioAggregateDeviceMainSubDeviceKey: out,
    kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: out]],
    kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: d.uuid.uuidString, kAudioSubTapDriftCompensationKey: true]],
  ]
  guard AudioHardwareCreateAggregateDevice(settings as CFDictionary, &device) == noErr else { note("no device"); return stop() }
  let made = AudioDeviceCreateIOProcIDWithBlock(&proc, device, nil) { _, input, _, _, _ in
    var peak: Float = 0
    for b in UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)) {
      guard let p = b.mData?.assumingMemoryBound(to: Float.self) else { continue }
      for i in 0..<(Int(b.mDataByteSize) / 4) { peak = max(peak, abs(p[i])) }
    }
    let now = DispatchTime.now().uptimeNanoseconds
    if peak > 0.02 && now - saidAt > 100_000_000 { saidAt = now; FileHandle.standardOutput.write("voice\n".data(using: .utf8)!) }
  }
  guard made == noErr, let p = proc, AudioDeviceStart(device, p) == noErr else { note("could not start"); return stop() }
  note("listening to \(ids.count) app(s) on \(out)")
}

Thread.detachNewThread { while readLine() != nil {}; exit(0) }
while true {
  let ids = processes().filter { id in let b = text(id, kAudioProcessPropertyBundleID).lowercased(); return apps.contains { b.contains($0) } }.sorted()
  let out = outputUID()
  if ids != listening || out != listeningOn {
    stop()
    listening = ids; listeningOn = out
    note("\(ids.count) voice app(s) of \(processes().count), output: \(out)")
    if !ids.isEmpty && !out.isEmpty { start(ids, out) }
  }
  Thread.sleep(forTimeInterval: 1)
}
