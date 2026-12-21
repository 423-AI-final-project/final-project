import Foundation
import ImageIO
import Vision

struct LabelResult: Codable {
    let label: String
    let confidence: Float
}

struct ImageAudit: Codable {
    let name: String
    let file: String
    let texts: [String]
    let labels: [LabelResult]
}

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let manifestURL = root.appendingPathComponent("apps/short-trip/public/assets/dishes/dish-images.json")
let catalogURL = root.appendingPathComponent("apps/short-trip/public/assets/dishes/catalog")
let outputURL = URL(fileURLWithPath: "/tmp/xingjian-dish-image-audit.json")

let data = try Data(contentsOf: manifestURL)
let manifest = try JSONSerialization.jsonObject(with: data) as! [String: [String: Any]]
var audits: [ImageAudit] = []

for name in manifest.keys.sorted() {
    guard let record = manifest[name], let image = record["image"] as? String else { continue }
    let file = URL(fileURLWithPath: image).lastPathComponent
    let imageURL = catalogURL.appendingPathComponent(file)
    guard FileManager.default.fileExists(atPath: imageURL.path) else { continue }

    let textRequest = VNRecognizeTextRequest()
    textRequest.recognitionLevel = .accurate
    textRequest.recognitionLanguages = ["zh-Hans", "en-US"]
    textRequest.usesLanguageCorrection = true
    textRequest.minimumTextHeight = 0.012

    let classifyRequest = VNClassifyImageRequest()
    let handler = VNImageRequestHandler(url: imageURL, options: [:])
    do {
        try handler.perform([textRequest, classifyRequest])
        let texts = (textRequest.results ?? []).compactMap { observation -> String? in
            guard let candidate = observation.topCandidates(1).first,
                  candidate.confidence >= 0.35 else { return nil }
            let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
            return text.count >= 2 ? text : nil
        }
        let labels = (classifyRequest.results ?? []).prefix(15).map {
            LabelResult(label: $0.identifier, confidence: $0.confidence)
        }
        audits.append(ImageAudit(name: name, file: file, texts: texts, labels: labels))
    } catch {
        audits.append(ImageAudit(name: name, file: file, texts: ["[Vision error] \(error)"], labels: []))
    }
}

let encoder = JSONEncoder()
encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
try encoder.encode(audits).write(to: outputURL)
print("Audited \(audits.count) images -> \(outputURL.path)")
