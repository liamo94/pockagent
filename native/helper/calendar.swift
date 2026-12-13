// Calendar and Reminders through EventKit (9.10). macOS asks once whether pockagent may use each;
// only `access` asks, when you turn one on in Settings → Tools. Every other command checks it has
// access and says so if not, so a prompt never appears in the middle of a reply.
//
// The helper runs these on its own (`runOnItsOwn` in main.swift), so macOS asks in the helper's
// name, with the reasons in its Info.plist, rather than the app that started it.

import EventKit
import Foundation

enum EventKitStore {
  static let store = EKEventStore()

  /// Which of the two: events (Calendar) or reminders (Reminders).
  enum Kind: String, Decodable {
    case events, reminders
    var entity: EKEntityType { self == .events ? .event : .reminder }
    var app: String { self == .events ? "Calendar" : "Reminders" }
  }

  static func statusName(_ kind: Kind) -> String {
    switch EKEventStore.authorizationStatus(for: kind.entity) {
    case .fullAccess: return "allowed"
    case .writeOnly: return "write-only"
    case .denied: return "denied"
    case .restricted: return "restricted"
    case .notDetermined: return "not-asked"
    @unknown default: return "denied"
    }
  }

  /// Whether pockagent may use each, without asking.
  static func status() {
    emit(["type": "status", "events": statusName(.events), "reminders": statusName(.reminders)])
  }

  struct AccessRequest: Decodable { let kind: Kind }

  /// Asks macOS for full access to one, if it hasn't been asked; says whether it's allowed.
  static func access(_ request: AccessRequest) async {
    do {
      let granted =
        request.kind == .events
        ? try await store.requestFullAccessToEvents()
        : try await store.requestFullAccessToReminders()
      emit(["type": "access", "granted": granted, "status": statusName(request.kind)])
    } catch {
      fail("denied", "macOS wouldn’t ask about \(request.kind.app): \(error.localizedDescription)")
    }
  }

  /// Stops with why, unless macOS lets pockagent read and add to `kind`.
  static func needAccess(_ kind: Kind) {
    guard EKEventStore.authorizationStatus(for: kind.entity) == .fullAccess else {
      fail(
        "no-access",
        "pockagent isn’t allowed to use \(kind.app). Turn it on in Settings → Tools, or in System Settings → Privacy & Security → \(kind.app == "Calendar" ? "Calendars" : "Reminders")."
      )
    }
  }

  static func ms(_ date: Date) -> Double { (date.timeIntervalSince1970 * 1000).rounded() }
  static func date(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }

  /// The calendar or list called `name` that can take new items, else the default one.
  static func target(_ kind: Kind, _ name: String?) -> EKCalendar? {
    if let name, !name.isEmpty {
      let named = store.calendars(for: kind.entity).first {
        $0.title.caseInsensitiveCompare(name) == .orderedSame && $0.allowsContentModifications
      }
      if let named { return named }
    }
    return kind == .events ? store.defaultCalendarForNewEvents : store.defaultCalendarForNewReminders()
  }

  static func names(_ kind: Kind) -> [String] {
    store.calendars(for: kind.entity).map(\.title)
  }

  // MARK: Events

  struct EventsRequest: Decodable {
    let from: Double
    let to: Double
  }

  /// Events from `from` to `to` (ms), in every calendar, earliest first, at most 200.
  static func events(_ request: EventsRequest) {
    needAccess(.events)
    let predicate = store.predicateForEvents(withStart: date(request.from), end: date(request.to), calendars: nil)
    let found = store.events(matching: predicate).sorted { $0.startDate < $1.startDate }
    let events: [[String: Any]] = found.prefix(200).map { event in
      [
        "title": event.title ?? "",
        "start": ms(event.startDate),
        "end": ms(event.endDate),
        "allDay": event.isAllDay,
        "calendar": event.calendar?.title ?? "",
        "location": event.location ?? "",
        "notes": String((event.notes ?? "").prefix(500)),
      ]
    }
    emit(["type": "events", "events": events, "more": max(0, found.count - 200), "calendars": names(.events)])
  }

  struct AddEventRequest: Decodable {
    let title: String
    let start: Double
    let end: Double
    let allDay: Bool
    let location: String?
    let notes: String?
    let calendar: String?
  }

  static func addEvent(_ request: AddEventRequest) {
    needAccess(.events)
    guard let calendar = target(.events, request.calendar) else {
      fail("bad-request", "There’s no calendar to add it to.")
    }
    let event = EKEvent(eventStore: store)
    event.title = request.title
    event.isAllDay = request.allDay
    event.startDate = date(request.start)
    event.endDate = date(request.end)
    if let location = request.location, !location.isEmpty { event.location = location }
    if let notes = request.notes, !notes.isEmpty { event.notes = notes }
    event.calendar = calendar
    do {
      try store.save(event, span: .thisEvent, commit: true)
      emit(["type": "added", "id": event.eventIdentifier ?? "", "calendar": calendar.title])
    } catch {
      fail("bad-request", "Calendar couldn’t add it: \(error.localizedDescription)")
    }
  }

  // MARK: Reminders

  struct RemindersRequest: Decodable {
    let list: String?
  }

  /// Open reminders, in one list or all, soonest due first, at most 200.
  static func reminders(_ request: RemindersRequest) async {
    needAccess(.reminders)
    var lists: [EKCalendar]? = nil
    if let name = request.list, !name.isEmpty {
      let named = store.calendars(for: .reminder).filter { $0.title.caseInsensitiveCompare(name) == .orderedSame }
      if named.isEmpty { fail("bad-request", "There’s no list called “\(name)”. Lists: \(names(.reminders).joined(separator: ", ")).") }
      lists = named
    }
    let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: lists)
    // Plain values only leave the callback: EventKit's objects stay on its side.
    let found: [[String: Any]] = await withCheckedContinuation { done in
      store.fetchReminders(matching: predicate) { reminders in
        let rows: [[String: Any]] = (reminders ?? []).map { reminder in
          var row: [String: Any] = [
            "title": reminder.title ?? "",
            "list": reminder.calendar?.title ?? "",
            "notes": String((reminder.notes ?? "").prefix(500)),
            "priority": reminder.priority,
          ]
          if let due = reminder.dueDateComponents, let date = due.date ?? Calendar.current.date(from: due) {
            row["due"] = ms(date)
            row["dueHasTime"] = due.hour != nil
          }
          return row
        }
        done.resume(returning: rows)
      }
    }
    let sorted = found.sorted { (($0["due"] as? Double) ?? .infinity) < (($1["due"] as? Double) ?? .infinity) }
    emit([
      "type": "reminders", "reminders": Array(sorted.prefix(200)), "more": max(0, sorted.count - 200),
      "lists": names(.reminders),
    ])
  }

  struct AddReminderRequest: Decodable {
    let title: String
    /// When it's due, in ms; with `dueHasTime` false, only its day counts.
    let due: Double?
    let dueHasTime: Bool?
    let notes: String?
    let list: String?
  }

  static func addReminder(_ request: AddReminderRequest) {
    needAccess(.reminders)
    guard let list = target(.reminders, request.list) else {
      fail("bad-request", "There’s no list to add it to.")
    }
    let reminder = EKReminder(eventStore: store)
    reminder.title = request.title
    reminder.calendar = list
    if let notes = request.notes, !notes.isEmpty { reminder.notes = notes }
    if let due = request.due {
      let parts: Set<Calendar.Component> =
        request.dueHasTime == false ? [.year, .month, .day] : [.year, .month, .day, .hour, .minute]
      reminder.dueDateComponents = Calendar.current.dateComponents(parts, from: date(due))
    }
    do {
      try store.save(reminder, commit: true)
      emit(["type": "added", "id": reminder.calendarItemIdentifier, "list": list.title])
    } catch {
      fail("bad-request", "Reminders couldn’t add it: \(error.localizedDescription)")
    }
  }

  struct RemoveRequest: Decodable { let id: String }

  /// Takes back a reminder pockagent just added (a card's Undo, 9.22). Nothing else is removed.
  static func removeReminder(_ request: RemoveRequest) {
    needAccess(.reminders)
    guard let reminder = store.calendarItem(withIdentifier: request.id) as? EKReminder else {
      fail("bad-request", "That reminder isn’t there any more.")
    }
    do {
      try store.remove(reminder, commit: true)
      emit(["type": "removed"])
    } catch {
      fail("bad-request", "Reminders couldn’t remove it: \(error.localizedDescription)")
    }
  }
}
