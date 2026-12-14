// Clipboard history (10.3): says when the clipboard changes, so main reads it only then. macOS's
// pasteboard has a change count that goes up with every copy; reading it is cheap, reading an image
// every second isn't. Runs until main stops it.

import AppKit

enum ClipboardWatch {
  /// A `changed` line each time something's copied, checked twice a second.
  static func watch() async {
    var last = NSPasteboard.general.changeCount
    while true {
      try? await Task.sleep(nanoseconds: 500_000_000)
      let now = NSPasteboard.general.changeCount
      if now != last {
        last = now
        emit(["type": "changed", "count": now])
      }
    }
  }
}
