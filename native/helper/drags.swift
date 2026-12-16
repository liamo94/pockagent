// Clicking away and dragging in (Liam's list, 16 December 2026): says when the left mouse button
// goes down or up, and when a drag starts anywhere on the Mac, so main can keep or bring back the
// window to drop on. A drag writes to the drag pasteboard as it starts, whichever app it's from,
// so its change count goes up. What it carries can't be read from here (macOS keeps it for where
// it's dropped), so any drag counts. Runs while pockagent does: every 100 ms while the button is
// up, every 30 ms while it's down (a drag only starts with it down).

import AppKit

enum DragWatch {
  /// A `mouse` line now and whenever the left button changes, and a `drag` line when a drag starts.
  static func watch() async {
    let drags = NSPasteboard(name: .drag)
    var count = drags.changeCount
    var down = NSEvent.pressedMouseButtons & 1 != 0
    emit(["type": "mouse", "down": down])
    while true {
      try? await Task.sleep(nanoseconds: down ? 30_000_000 : 100_000_000)
      let isDown = NSEvent.pressedMouseButtons & 1 != 0
      if isDown != down {
        down = isDown
        emit(["type": "mouse", "down": down])
      }
      let now = drags.changeCount
      if now != count {
        count = now
        emit(["type": "drag"])
      }
    }
  }
}
