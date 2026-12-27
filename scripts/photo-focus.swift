// Acha o rosto de cada foto de public/players e grava onde ele está, para a carta enquadrar sem cortar ninguém.
// Uso, sempre que entrar foto nova (macOS, sem rede):  swift scripts/photo-focus.swift
// Saída: src/v3/data/photoFocus.json, { começo do nome do arquivo: [x do centro, y do centro, altura do rosto] } em % da imagem.
import CoreImage
import Foundation
import Vision

let folder = "public/players", out = "src/v3/data/photoFocus.json"
let ctx = CIContext(), gray = CIColor(red: 0.45, green: 0.5, blue: 0.55)
var rows: [String] = [], lost: [String] = []
for file in try FileManager.default.contentsOfDirectory(atPath: folder).filter({ $0.hasSuffix(".webp") }).sorted() {
  guard let image = CIImage(contentsOf: URL(fileURLWithPath: "\(folder)/\(file)")) else { lost.append(file); continue }
  // Recorte transparente ganha fundo cinza: sobre preto, cabelo escuro some.
  let flat = image.composited(over: CIImage(color: gray).cropped(to: image.extent))
  guard let pixels = ctx.createCGImage(flat, from: image.extent) else { lost.append(file); continue }
  let request = VNDetectFaceRectanglesRequest()
  try VNImageRequestHandler(cgImage: pixels, options: [:]).perform([request])
  // Em foto de evento aparece colega ao lado: vale o rosto maior e mais perto do meio.
  func pull(_ b: CGRect) -> CGFloat { b.width * b.height * (1 - abs(b.midX - 0.5)) }
  guard let face = (request.results ?? []).map(\.boundingBox).max(by: { pull($0) < pull($1) }) else { lost.append(file); continue }
  let cut = { (v: CGFloat) in Int((v * 100).rounded()) }
  rows.append("  \"\(file.dropLast(5).prefix(13))\": [\(cut(face.midX)), \(cut(1 - face.midY)), \(cut(face.height))]")
}
try ("{\n" + rows.joined(separator: ",\n") + "\n}\n").write(toFile: out, atomically: true, encoding: .utf8)
print("\(rows.count) fotos em \(out)")
if !lost.isEmpty { print("Sem rosto, a carta usa o enquadramento padrão: \(lost.joined(separator: ", "))") }
