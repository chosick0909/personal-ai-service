// Person matte for every frame: seg <frames dir> <out dir> <from> <to>.  Reads fNNNNN.jpg, writes fNNNNN.png: black with the matte as its alpha.
import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
let inDir = URL(fileURLWithPath: args[1]), outDir = URL(fileURLWithPath: args[2])
let from = Int(args[3])!, to = Int(args[4])!
let ctx = CIContext(options: [.workingColorSpace: NSNull()])
let req = VNGeneratePersonSegmentationRequest()
req.qualityLevel = .accurate
req.outputPixelFormat = kCVPixelFormatType_OneComponent8
if from <= to { for n in from...to {
  autoreleasepool {
    let name = String(format: "f%05d", n)
    guard let src = CGImageSourceCreateWithURL(inDir.appendingPathComponent(name + ".jpg") as CFURL, nil), let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return }
    let handler = VNImageRequestHandler(cgImage: cg, options: [:])
    do { try handler.perform([req]) } catch { print("fail", name); return }
    guard let buf = req.results?.first?.pixelBuffer else { return }
    let w = cg.width, h = cg.height
    var mask = CIImage(cvPixelBuffer: buf)
    mask = mask.transformed(by: CGAffineTransform(scaleX: CGFloat(w) / mask.extent.width, y: CGFloat(h) / mask.extent.height))
    var gray = [UInt8](repeating: 0, count: w * h)
    ctx.render(mask, toBitmap: &gray, rowBytes: w, bounds: CGRect(x: 0, y: 0, width: w, height: h), format: .L8, colorSpace: nil)
    var rgba = [UInt8](repeating: 0, count: w * h * 4)
    for i in 0..<(w * h) { rgba[i * 4 + 3] = gray[i] }
    let provider = CGDataProvider(data: Data(rgba) as CFData)!
    let img = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
    let dest = CGImageDestinationCreateWithURL(outDir.appendingPathComponent(name + ".png") as CFURL, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, img, nil); CGImageDestinationFinalize(dest)
  }
} }
print("done", from, to)
