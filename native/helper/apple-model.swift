// Apple Intelligence's on-device model, through the Foundation Models framework (7.13). On macOS
// 27 it sees images too (9.23): each turn's go before its text.

import Foundation
import FoundationModels
import ImageIO

/// Needs macOS 26: main.swift answers for older Macs.
@available(macOS 26.0, *)
enum AppleModel {
  /// A chat to answer: its instructions, the turns so far, and how to answer the last one.
  struct Request: Decodable {
    struct Turn: Decodable {
      /// `user` or `assistant`.
      let role: String
      let text: String
      /// Images in the turn, base64 PNG, JPEG, GIF or WebP, before its text (macOS 27).
      let images: [String]?
    }

    let instructions: String?
    /// Oldest first, ending with your latest message.
    let turns: [Turn]
    let maxTokens: Int?
    let temperature: Double?
    /// A JSON Schema the reply is held to (guided generation), for a reply shape.
    let schema: GenerationSchema?
  }

  /// `{ available, contextSize, images }`, or `{ available: false, reason }`. Never fails.
  static func status() async {
    let model = SystemLanguageModel.default
    switch model.availability {
    case .available:
      emit(["available": true, "contextSize": model.contextSize, "images": seesImages(model)])
    case .unavailable(let reason):
      emit(["available": false, "reason": unavailable(reason)])
    }
  }

  /// Streams the reply as `start`, `delta`s and `done`, or ends with an `error`.
  static func respond(_ request: Request) async {
    let model = SystemLanguageModel.default
    if case .unavailable(let reason) = model.availability {
      fail("model-unavailable", unavailable(reason))
    }
    guard let latest = request.turns.last, latest.role == "user" else {
      fail("bad-request", "A chat for Apple Intelligence has to end with your message.")
    }

    // The chat so far, as the framework keeps it: what a session would have said and heard.
    var entries: [Transcript.Entry] = []
    if let instructions = request.instructions, !instructions.isEmpty {
      entries.append(.instructions(.init(segments: [text(instructions)], toolDefinitions: [])))
    }
    for turn in request.turns.dropLast() {
      entries.append(
        turn.role == "assistant"
          ? .response(.init(assetIDs: [], segments: [text(turn.text)]))
          : .prompt(.init(segments: segments(turn, model))))
    }
    let prompt = promptOf(latest, model)
    let session = LanguageModelSession(model: model, transcript: Transcript(entries: entries))
    let options = GenerationOptions(temperature: request.temperature, maximumResponseTokens: request.maxTokens)

    var start: [String: Any] = ["type": "start", "contextSize": model.contextSize]
    if #available(macOS 26.4, *) {
      let asked = entries + [.prompt(.init(segments: segments(latest, model)))]
      if var tokens = try? await model.tokenCount(for: asked) {
        if let schema = request.schema { tokens += (try? await model.tokenCount(for: schema)) ?? 0 }
        start["inputTokens"] = tokens
      }
    }
    emit(start)

    do {
      var written = ""
      if let schema = request.schema {
        // The JSON is whole only at the end, so it goes in one piece.
        for try await snapshot in session.streamResponse(to: prompt, schema: schema, options: options) {
          written = snapshot.content.jsonString
        }
        emit(["type": "delta", "text": written])
      } else {
        for try await snapshot in session.streamResponse(to: prompt, options: options) {
          let now = snapshot.content
          // Each snapshot is the reply so far; send what's new.
          if now.hasPrefix(written), now.count > written.count {
            emit(["type": "delta", "text": String(now.dropFirst(written.count))])
          }
          written = now
        }
      }
      var done: [String: Any] = ["type": "done"]
      if #available(macOS 26.4, *), let tokens = try? await model.tokenCount(for: written) {
        done["outputTokens"] = tokens
      }
      emit(done)
    } catch let error as LanguageModelSession.GenerationError {
      let (kind, message) = described(error)
      fail(kind, message)
    } catch {
      // macOS 27 throws its own kind of error, for every model the framework runs.
      if #available(macOS 27.0, *), let error = error as? LanguageModelError {
        let (kind, message) = described(error)
        fail(kind, message)
      }
      fail("other", error.localizedDescription)
    }
  }

  private static func text(_ content: String) -> Transcript.Segment {
    .text(.init(content: content))
  }

  /// Whether the model sees images: Apple's model does from macOS 27 (AFM 3).
  static func seesImages(_ model: SystemLanguageModel) -> Bool {
    if #available(macOS 27.0, *) { return model.capabilities.contains(.vision) }
    return false
  }

  /// A turn's images that could be read, where the model sees them.
  private static func images(_ turn: Request.Turn, _ model: SystemLanguageModel) -> [CGImage] {
    guard seesImages(model) else { return [] }
    return (turn.images ?? []).compactMap { base64 in
      guard let data = Data(base64Encoded: base64),
        let source = CGImageSourceCreateWithData(data as CFData, nil)
      else { return nil }
      return CGImageSourceCreateImageAtIndex(source, 0, nil)
    }
  }

  /// A turn of yours as the transcript keeps it: its images, then its text.
  private static func segments(_ turn: Request.Turn, _ model: SystemLanguageModel) -> [Transcript.Segment] {
    var segments: [Transcript.Segment] = []
    if #available(macOS 27.0, *) {
      for image in images(turn, model) {
        segments.append(.attachment(.init(content: .image(Transcript.ImageAttachment(image)))))
      }
    }
    return segments + [text(turn.text)]
  }

  /// Your latest message as the prompt it answers: its images, then its text.
  private static func promptOf(_ turn: Request.Turn, _ model: SystemLanguageModel) -> Prompt {
    if #available(macOS 27.0, *) {
      let pictures = images(turn, model)
      if !pictures.isEmpty {
        return Prompt {
          for picture in pictures { Attachment(picture) }
          turn.text
        }
      }
    }
    return Prompt(turn.text)
  }

  private static func unavailable(_ reason: SystemLanguageModel.Availability.UnavailableReason) -> String {
    switch reason {
    case .appleIntelligenceNotEnabled:
      return "Apple Intelligence is off. Turn it on in System Settings → Apple Intelligence & Siri."
    case .deviceNotEligible:
      return "This Mac can’t run Apple Intelligence."
    case .modelNotReady:
      return "Apple Intelligence is still getting its model ready. Try again in a few minutes."
    @unknown default:
      return "Apple Intelligence isn’t available right now."
    }
  }

  /// The error as one of pockagent's kinds (core/ai/errors.ts), with a sentence for the error box.
  private static func described(_ error: LanguageModelSession.GenerationError) -> (String, String) {
    switch error {
    case .exceededContextWindowSize:
      return ("too-long", "This chat is too long for Apple Intelligence.")
    case .guardrailViolation:
      return ("refused", "Apple Intelligence’s safety checks stopped this reply.")
    case .refusal:
      return ("refused", "Apple Intelligence declined to answer.")
    case .unsupportedLanguageOrLocale:
      return ("refused", "Apple Intelligence doesn’t support this language yet.")
    case .assetsUnavailable:
      return ("model-unavailable", "Apple Intelligence’s model isn’t ready. Try again in a few minutes.")
    case .rateLimited:
      return ("rate-limited", "Apple Intelligence is busy. Wait a moment and retry.")
    case .concurrentRequests:
      return ("overloaded", "Apple Intelligence is answering something else. Try again when it’s done.")
    default:
      return ("other", error.localizedDescription)
    }
  }

  @available(macOS 27.0, *)
  private static func described(_ error: LanguageModelError) -> (String, String) {
    switch error {
    case .contextSizeExceeded:
      return ("too-long", "This chat is too long for Apple Intelligence.")
    case .guardrailViolation:
      return ("refused", "Apple Intelligence’s safety checks stopped this reply.")
    case .refusal:
      return ("refused", "Apple Intelligence declined to answer.")
    case .unsupportedLanguageOrLocale:
      return ("refused", "Apple Intelligence doesn’t support this language yet.")
    case .rateLimited:
      return ("rate-limited", "Apple Intelligence is busy. Wait a moment and retry.")
    default:
      return ("other", error.localizedDescription)
    }
  }
}
