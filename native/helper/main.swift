// pockagent's helper: the macOS frameworks main can't reach from JavaScript, behind a small command
// line. Main runs it once per job, sends a request as JSON on stdin, and reads JSON lines back on
// stdout. See src/core/ai/harness/helper/ and docs/concepts/harnesses.md.
//
//   pockagent-helper status       Whether Apple Intelligence can answer, and its window.
//   pockagent-helper respond      A reply from Apple Intelligence, streamed.
//   pockagent-helper languages    The languages this Mac can transcribe.
//   pockagent-helper transcribe   An audio file's transcript, a segment at a time.
//   pockagent-helper recognize    The text on a PDF's scanned pages, a page at a time (8.9).
//   pockagent-helper shrink       Pictures from Office files made small enough to send (8.10).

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

let command = CommandLine.arguments.dropFirst().first ?? ""
switch command {
case "status":
  await AppleModel.status()
case "respond":
  await AppleModel.respond(readRequest(AppleModel.Request.self))
case "languages":
  await Transcription.languages()
case "transcribe":
  await Transcription.transcribe(readRequest(Transcription.Request.self))
case "recognize":
  await Scans.recognize(readRequest(Scans.Request.self))
case "shrink":
  Pictures.shrink(readRequest(Pictures.Request.self))
default:
  fail("bad-request", "Unknown command “\(command)”.")
}
