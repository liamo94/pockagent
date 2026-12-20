// Transcription on this Mac, through Apple's SpeechAnalyzer (7.7).

import AVFAudio
import CoreMedia
import Foundation
import Speech

/// Needs macOS 26 (SpeechAnalyzer): main.swift answers for older Macs.
@available(macOS 26.0, *)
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

/// Words as you speak (12.25): the microphone's sound, a tenth of a second at a time, through
/// SpeechAnalyzer, which says its rough words as it goes and settles them. The request is the first
/// line on stdin; 16 kHz, 16-bit mono PCM follows until stdin closes. Emits `listening`, then
/// `partial`s (the newest words, each replacing the last) and `final`s (settled), then `done`.
@available(macOS 26.0, *)
enum Listening {
  struct Request: Decodable {
    let language: String?
    let download: Bool?
  }

  static func listen() async {
    let input = FileHandle.standardInput
    // The request is everything up to the first newline; what follows is sound.
    var pending = Data()
    var line = Data()
    while true {
      let chunk = input.availableData
      if chunk.isEmpty { fail("bad-request", "The helper got no request.") }
      pending.append(chunk)
      if let newline = pending.firstIndex(of: 10) {
        line = pending[pending.startIndex..<newline]
        pending = Data(pending[pending.index(after: newline)...])
        break
      }
    }
    guard let request = try? JSONDecoder().decode(Request.self, from: line) else {
      fail("bad-request", "The helper couldn’t read its request.")
    }
    let asked = request.language.map { Locale(identifier: $0) } ?? Locale.current
    guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: asked) else {
      let name = Locale.current.localizedString(forIdentifier: asked.identifier) ?? asked.identifier
      fail("model-unavailable", "This Mac can’t transcribe \(name). Pick another language in Settings → Audio.")
    }
    let transcriber = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
    do {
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
      guard
        let wanted = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]),
        let given = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
        let converter = AVAudioConverter(from: given, to: wanted)
      else {
        fail("other", "This Mac couldn’t set up listening.")
      }
      let (sound, feed) = AsyncStream<AnalyzerInput>.makeStream()
      let analyzer = SpeechAnalyzer(modules: [transcriber])
      let results = Task.detached {
        for try await result in transcriber.results {
          emit(["type": result.isFinal ? "final" : "partial", "text": String(result.text.characters)])
        }
      }
      try await analyzer.start(inputSequence: sound)
      emit(["type": "listening", "language": locale.identifier])

      // Sound from stdin, on a thread of its own: reading it blocks.
      let reading = Task.detached {
        var leftover = pending
        func send(_ data: Data) {
          leftover.append(data)
          let frames = leftover.count / 2
          guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: given, frameCapacity: AVAudioFrameCount(frames))
          else { return }
          buffer.frameLength = AVAudioFrameCount(frames)
          leftover.withUnsafeBytes { bytes in
            _ = memcpy(buffer.int16ChannelData![0], bytes.baseAddress!, frames * 2)
          }
          leftover = leftover.count % 2 == 1 ? Data([leftover.last!]) : Data()
          let capacity = AVAudioFrameCount(Double(frames) * wanted.sampleRate / given.sampleRate) + 16
          guard let converted = AVAudioPCMBuffer(pcmFormat: wanted, frameCapacity: capacity) else { return }
          var given: AVAudioPCMBuffer? = buffer
          var error: NSError?
          converter.convert(to: converted, error: &error) { _, status in
            guard let next = given else {
              status.pointee = .noDataNow
              return nil
            }
            given = nil
            status.pointee = .haveData
            return next
          }
          if converted.frameLength > 0 { feed.yield(AnalyzerInput(buffer: converted)) }
        }
        send(Data())
        while true {
          let chunk = input.availableData
          if chunk.isEmpty { break }
          send(chunk)
        }
        feed.finish()
      }
      await reading.value
      try await analyzer.finalizeAndFinishThroughEndOfInput()
      try await results.value
      emit(["type": "done"])
    } catch {
      fail("other", error.localizedDescription)
    }
  }
}
