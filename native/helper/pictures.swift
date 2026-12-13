// Shrinking pictures from Office files to send to a model (8.10): ImageIO reads any format this Mac
// knows (TIFF and BMP too, which models don't take) and draws it no bigger than asked.

import Foundation
import ImageIO
import UniformTypeIdentifiers

enum Pictures {
  /// The pictures, as base64 in the JSON, the longest side to draw them at, and the most bytes each may be.
  struct Request: Decodable {
    let pictures: [Data]
    let side: Int
    let maxBytes: Int
  }

  /// Streams a `picture` line for each (`{ index, mediaType, data }`, or `{ index }` alone for one
  /// that can't be read), then `done`.
  static func shrink(_ request: Request) {
    for (index, data) in request.pictures.enumerated() {
      if let (type, out) = shrunk(data, side: request.side, maxBytes: request.maxBytes) {
        emit(["type": "picture", "index": index, "mediaType": type, "data": out.base64EncodedString()])
      } else {
        emit(["type": "picture", "index": index])
      }
    }
    emit(["type": "done"])
  }

  /// A PNG when it's see-through and that fits, else a JPEG on white.
  static func shrunk(_ data: Data, side: Int, maxBytes: Int) -> (String, Data)? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: side,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else { return nil }
    let opaque: [CGImageAlphaInfo] = [.none, .noneSkipFirst, .noneSkipLast]
    if !opaque.contains(image.alphaInfo), let png = encode(image, as: .png), png.count <= maxBytes {
      return ("image/png", png)
    }
    guard let flat = onWhite(image), let jpeg = encode(flat, as: .jpeg), jpeg.count <= maxBytes else { return nil }
    return ("image/jpeg", jpeg)
  }

  /// JPEG has no transparency: without a background, see-through pixels would turn black.
  static func onWhite(_ image: CGImage) -> CGImage? {
    guard
      let context = CGContext(
        data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return nil }
    let rect = CGRect(x: 0, y: 0, width: image.width, height: image.height)
    context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    context.fill(rect)
    context.draw(image, in: rect)
    return context.makeImage()
  }

  static func encode(_ image: CGImage, as type: UTType) -> Data? {
    let out = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else {
      return nil
    }
    let quality: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: 0.9]
    CGImageDestinationAddImage(destination, image, type == .jpeg ? quality as CFDictionary : nil)
    return CGImageDestinationFinalize(destination) ? out as Data : nil
  }
}
