// Clicking away keeps a drag (Liam's list, 16 December 2026): says when the mouse button goes down
// or up, and when a drag starts anywhere on the Mac, so main can keep the window open while you
// drag something from Finder into it. A drag writes to the drag pasteboard as it starts, whichever
// app it's from, so its change count goes up. Checked every 30 ms while the window shows; main
// stops it when the window hides.

import AppKit

enum DragWatch {
  /// A `mouse` line now and whenever the left button changes, and a `drag` line when a drag starts.
  static func watch() async {
    let drags = NSPasteboard(name: .drag)
    var count = drags.changeCount
    var down = NSEvent.pressedMouseButtons & 1 != 0
    emit(["type": "mouse", "down": down])
    while true {
      try? await Task.sleep(nanoseconds: 30_000_000)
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
