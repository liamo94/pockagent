// pockagent's helper: the macOS frameworks main can't reach from JavaScript, behind a small command
// line. Main runs it once per job, sends a request as JSON on stdin, and reads JSON lines back on
// stdout. See src/core/ai/harness/helper/ and docs/concepts/harnesses.md.
//
//   pockagent-helper status       Whether Apple Intelligence can answer, and its window.
//   pockagent-helper respond      A reply from Apple Intelligence, streamed.
//   pockagent-helper languages    The languages this Mac can transcribe.
//   pockagent-helper transcribe   An audio file's transcript, a segment at a time.
//   pockagent-helper listen       Words as you speak, from sound sent on stdin (12.25).
//   pockagent-helper recognize    The text on a PDF's scanned pages, a page at a time (8.9).
//   pockagent-helper shrink       Pictures from Office files made small enough to send (8.10).
//   pockagent-helper calendar-*   Your calendar and reminders through EventKit (9.10): status,
//                                 access, events, add-event, reminders, add-reminder,
//                                 remove-reminder. Run on their own (below).
//   pockagent-helper automation   Whether pockagent may send an app Apple events, without asking (10.1).
//   pockagent-helper clipboard-watch  A line each time the clipboard changes, until stopped (10.3).
//   pockagent-helper drag-watch  The mouse button and drags starting, until stopped (dragging in).

import Foundation

/// Writes one line of JSON to stdout, as soon as it's written.
func emit(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else { return }
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

/// Says what went wrong, as a kind main knows, and exits.
func fail(_ kind: String, _ message: String) -> Never {
  emit(["type": "error", "kind": kind, "message": message])
  exit(1)
}

/// Everything on stdin, as JSON.
func readRequest<T: Decodable>(_ type: T.Type) -> T {
  let data = FileHandle.standardInput.readDataToEndOfFile()
  do {
    return try JSONDecoder().decode(type, from: data)
  } catch {
    fail("bad-request", "The helper couldn’t read its request: \(error)")
  }
}

// macOS asks about your calendar in the name of the app responsible for a process: started by
// pockagent, that's Electron, whose Info.plist (in development) gives no reason, so the request would
// fail. A copy of the helper started "disclaimed" is responsible for itself, and macOS asks in its
// name, with the reasons in its own Info.plist (linked in by scripts/build-helper.mjs).
@_silgen_name("responsibility_spawnattrs_setdisclaim")
func responsibility_spawnattrs_setdisclaim(_ attrs: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

/// Runs this command again in a copy of the helper responsible for itself, with the same stdin and
/// stdout, and exits as it does.
func runOnItsOwn() -> Never {
  var attributes: posix_spawnattr_t? = nil
  posix_spawnattr_init(&attributes)
  _ = responsibility_spawnattrs_setdisclaim(&attributes, 1)
  var environment = ProcessInfo.processInfo.environment
  environment["POCKAGENT_HELPER_ON_ITS_OWN"] = "1"
  let path = Bundle.main.executablePath ?? CommandLine.arguments[0]
  let argv = ([path] + CommandLine.arguments.dropFirst()).map { strdup($0) } + [nil]
  let envp = environment.map { strdup("\($0)=\($1)") } + [nil]
  var pid: pid_t = 0
  guard posix_spawn(&pid, path, nil, &attributes, argv, envp) == 0 else {
    fail("bad-request", "The helper couldn’t start on its own.")
  }
  var status: Int32 = 0
  while waitpid(pid, &status, 0) == -1 && errno == EINTR {}
  exit((status & 0x7f) == 0 ? (status >> 8) & 0xff : 1)
}

let command = CommandLine.arguments.dropFirst().first ?? ""
if command.hasPrefix("calendar-") && ProcessInfo.processInfo.environment["POCKAGENT_HELPER_ON_ITS_OWN"] == nil {
  runOnItsOwn()
}
// Apple Intelligence and SpeechAnalyzer need macOS 26; the rest runs on 15 (13.1). On an older Mac
// these say so, in the shapes main already reads.
let needsTahoe = "needs macOS 26 or later"
switch command {
case "status":
  if #available(macOS 26.0, *) {
    await AppleModel.status()
  } else {
    emit(["available": false, "reason": "Apple Intelligence \(needsTahoe)."])
  }
case "respond":
  if #available(macOS 26.0, *) {
    await AppleModel.respond(readRequest(AppleModel.Request.self))
  } else {
    fail("model-unavailable", "Apple Intelligence \(needsTahoe).")
  }
case "languages":
  if #available(macOS 26.0, *) {
    await Transcription.languages()
  } else {
    emit(["type": "languages", "current": NSNull(), "languages": [] as [Any]])
  }
case "transcribe":
  if #available(macOS 26.0, *) {
    await Transcription.transcribe(readRequest(Transcription.Request.self))
  } else {
    fail("model-unavailable", "Transcribing on this Mac \(needsTahoe). Pick another way in Settings → Audio.")
  }
case "listen":
  if #available(macOS 26.0, *) {
    await Listening.listen()
  } else {
    fail("model-unavailable", "Live words on this Mac \(needsTahoe). Pick another way in Settings → Audio.")
  }
case "recognize":
  await Scans.recognize(readRequest(Scans.Request.self))
case "shrink":
  Pictures.shrink(readRequest(Pictures.Request.self))
case "calendar-status":
  EventKitStore.status()
case "calendar-access":
  await EventKitStore.access(readRequest(EventKitStore.AccessRequest.self))
case "calendar-events":
  EventKitStore.events(readRequest(EventKitStore.EventsRequest.self))
case "calendar-add-event":
  EventKitStore.addEvent(readRequest(EventKitStore.AddEventRequest.self))
case "calendar-reminders":
  await EventKitStore.reminders(readRequest(EventKitStore.RemindersRequest.self))
case "calendar-add-reminder":
  EventKitStore.addReminder(readRequest(EventKitStore.AddReminderRequest.self))
case "calendar-remove-reminder":
  EventKitStore.removeReminder(readRequest(EventKitStore.RemoveRequest.self))
case "automation":
  Automation.access(readRequest(Automation.Request.self))
case "clipboard-watch":
  await ClipboardWatch.watch()
case "drag-watch":
  await DragWatch.watch()
default:
  fail("bad-request", "Unknown command “\(command)”.")
}
