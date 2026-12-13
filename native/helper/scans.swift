// Reading scanned PDF pages (8.9): PDFKit draws each page as a picture, and Vision's text
// recognition reads the text in it, all on this Mac.

import AppKit
import Foundation
import PDFKit
import Vision

enum Scans {
  /// A PDF, sent as base64 in the JSON so it's never written to disk, and the pages to read, from 1.
  struct Request: Decodable {
    let pdf: Data
    let pages: [Int]
  }

  /// The longer side of the picture each page is drawn as, in pixels: enough for small print.
  static let side: CGFloat = 2400

  /// Streams `page` lines (`{ page, text }`, text empty when there's none) then `done`, or an `error`.
  static func recognize(_ request: Request) async {
    guard let document = PDFDocument(data: request.pdf) else {
      fail("bad-request", "That PDF couldn’t be read.")
    }
    if document.isLocked { fail("bad-request", "That PDF is password-protected.") }
    for number in request.pages {
      guard number >= 1, number <= document.pageCount, let page = document.page(at: number - 1) else { continue }
      var text = ""
      if let image = picture(of: page) {
        do {
          text = try await read(image)
        } catch {
          fail("unknown", "Text recognition failed on page \(number): \(error.localizedDescription)")
        }
      }
      emit(["type": "page", "page": number, "text": text])
    }
    emit(["type": "done"])
  }

  /// The page drawn on white, its longer side `side` pixels, turned the way the PDF says.
  static func picture(of page: PDFPage) -> CGImage? {
    let bounds = page.bounds(for: .mediaBox)
    let turned = page.rotation % 180 != 0
    let (width, height) = turned ? (bounds.height, bounds.width) : (bounds.width, bounds.height)
    guard width > 0, height > 0 else { return nil }
    let scale = side / max(width, height)
    let size = NSSize(width: (width * scale).rounded(), height: (height * scale).rounded())
    let image = page.thumbnail(of: size, for: .mediaBox)
    var rect = CGRect(origin: .zero, size: size)
    return image.cgImage(forProposedRect: &rect, context: nil, hints: nil)
  }

  /// The text Vision finds, a line per piece of text it sees, in reading order.
  static func read(_ image: CGImage) async throws -> String {
    var request = RecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.automaticallyDetectsLanguage = true
    let found = try await request.perform(on: image)
    return found.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
  }
}
