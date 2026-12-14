// Whether pockagent may send an app Apple events (10.1), without asking. macOS asks the first time
// pockagent reads a browser's tab or Finder's selection; this lets the composer offer "Show its
// tab" instead of macOS asking the moment you open pockagent. Run by pockagent, not on its own, so
// it answers for the app that sends the events (the same one osascript runs under).

import CoreServices
import Foundation

enum Automation {
  struct Request: Decodable { let bundleId: String }

  /// `{ access }`: allowed, denied, ask (macOS hasn't asked yet) or not-running.
  static func access(_ request: Request) {
    var target = AEAddressDesc()
    let created = request.bundleId.withCString { id in
      AECreateDesc(DescType(typeApplicationBundleID), id, strlen(id), &target)
    }
    guard created == noErr else { fail("bad-request", "Couldn’t name the app \(request.bundleId).") }
    defer { AEDisposeDesc(&target) }
    let status = AEDeterminePermissionToAutomateTarget(
      &target, AEEventClass(typeWildCard), AEEventID(typeWildCard), false)
    let access: String
    switch status {
    case noErr: access = "allowed"
    case OSStatus(errAEEventNotPermitted): access = "denied"
    case OSStatus(procNotFound): access = "not-running"
    default: access = "ask"
    }
    emit(["type": "automation", "access": access])
  }
}
