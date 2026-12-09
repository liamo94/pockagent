// Transcription on this Mac, through Apple's SpeechAnalyzer (7.7).

import AVFAudio
import CoreMedia
import Foundation
import Speech

enum Transcription {
  /// An audio file to transcribe, and the language it's in: an identifier like `en_GB`, or none for the Mac's.
  struct Request: Decodable {
    let path: String
    let language: String?
    /// Whether a language this Mac hasn't got may download from Apple. False in local-only mode.
    let download: Bool?
  }

  /// `{ type: 'languages', current, languages: [{ id, name, installed }] }`: what it can transcribe,
  /// named in the Mac's language, and which are on this Mac already. `current` is the Mac's own.
  static func languages() async {
    let installed = Set(await SpeechTranscriber.installedLocales.map(\.identifier))
    let current = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current)?.identifier
    let languages = await SpeechTranscriber.supportedLocales
      .map { locale -> [String: Any] in
        [
          "id": locale.identifier,
          "name": Locale.current.localizedString(forIdentifier: locale.identifier) ?? locale.identifier,
          "installed": installed.contains(locale.identifier),
        ]
      }
    emit(["type": "languages", "current": current ?? NSNull(), "languages": languages])
  }

  /// Streams the transcript as `start`, `segment`s and `done`, or ends with an `error`.
  static func transcribe(_ request: Request) async {
    let asked = request.language.map { Locale(identifier: $0) } ?? Locale.current
    guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: asked) else {
      let name = Locale.current.localizedString(forIdentifier: asked.identifier) ?? asked.identifier
      fail("model-unavailable", "This Mac can’t transcribe \(name). Pick another language in Settings → Audio.")
    }
    let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)
    do {
      // A language used for the first time downloads from Apple, once.
      if let download = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
        if request.download == false {
          let name = Locale.current.localizedString(forIdentifier: locale.identifier) ?? locale.identifier
          fail(
            "model-unavailable",
            "\(name) isn’t on this Mac yet, and Local only is on. Turn it off to download \(name) from Apple, once.")
        }
        emit(["type": "downloading", "language": locale.identifier])
        try await download.downloadAndInstall()
      }
      guard let file = try? AVAudioFile(forReading: URL(fileURLWithPath: request.path)) else {
        fail("other", "This Mac couldn’t read the audio. Save it as M4A or MP3, then attach that.")
      }
      let seconds = Double(file.length) / file.fileFormat.sampleRate
      emit(["type": "start", "language": locale.identifier, "seconds": seconds])

      let analyzer = SpeechAnalyzer(modules: [transcriber])
      let segments = Task {
        for try await result in transcriber.results {
          emit([
            "type": "segment",
            "text": String(result.text.characters),
            "start": result.range.start.seconds,
            "end": result.range.end.seconds,
          ])
        }
      }
      if let end = try await analyzer.analyzeSequence(from: file) {
        try await analyzer.finalizeAndFinish(through: end)
      } else {
        await analyzer.cancelAndFinishNow()
      }
      try await segments.value
      emit(["type": "done", "language": locale.identifier, "seconds": seconds])
    } catch {
      fail("other", error.localizedDescription)
    }
  }
}
