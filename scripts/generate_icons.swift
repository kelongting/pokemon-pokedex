import AppKit
import CoreGraphics
import Foundation

let size = 1024
let canvasRect = CGRect(x: 0, y: 0, width: size, height: size)

guard let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
) else {
    fputs("错误：无法创建 1024x1024 位图缓冲区\n", stderr)
    exit(1)
}
bitmap.size = NSSize(width: size, height: size)

guard let nsContext = NSGraphicsContext(bitmapImageRep: bitmap) else {
    fputs("错误：无法创建绘图上下文\n", stderr)
    exit(1)
}

let ctx = nsContext.cgContext
let colorSpace = CGColorSpaceCreateDeviceRGB()

func rgba(_ hex: UInt32, _ alpha: CGFloat = 1.0) -> CGColor {
    let r = CGFloat((hex >> 16) & 0xFF) / 255.0
    let g = CGFloat((hex >> 8) & 0xFF) / 255.0
    let b = CGFloat(hex & 0xFF) / 255.0
    return CGColor(colorSpace: colorSpace, components: [r, g, b, alpha])!
}

func makeLinearGradient(_ colors: [CGColor], _ locations: [CGFloat]) -> CGGradient {
    CGGradient(colorsSpace: colorSpace, colors: colors as CFArray, locations: locations)!
}

func makeRadialGradient(_ colors: [CGColor], _ locations: [CGFloat]) -> CGGradient {
    CGGradient(colorsSpace: colorSpace, colors: colors as CFArray, locations: locations)!
}

// 清空画布为完全透明
ctx.clear(canvasRect)
ctx.setAllowsAntialiasing(true)
ctx.setShouldAntialias(true)
ctx.interpolationQuality = .high

// 1. macOS Squircle 底板（824x824，每侧留 100px 边距，圆角 185px）
let tileRect = CGRect(x: 100, y: 100, width: 824, height: 824)
let tileRadius: CGFloat = 185
let tilePath = CGPath(roundedRect: tileRect, cornerWidth: tileRadius, cornerHeight: tileRadius, transform: nil)

// 底板轻微向下投影
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -16), blur: 28, color: rgba(0x000000, 0.22))
ctx.addPath(tilePath)
ctx.setFillColor(rgba(0xFFFFFF, 1.0))
ctx.fillPath()
ctx.restoreGState()

// 底板陶瓷白 -> 冷灰线性渐变（CoreGraphics Y 向上：顶部 y=924 为 #FFFFFF，底部 y=100 为 #E5EAF0）
ctx.saveGState()
ctx.addPath(tilePath)
ctx.clip()
let bgGradient = makeLinearGradient([rgba(0xFFFFFF), rgba(0xF5F7FA), rgba(0xE5EAF0)], [0.0, 0.55, 1.0])
ctx.drawLinearGradient(
    bgGradient,
    start: CGPoint(x: 512, y: tileRect.maxY),
    end: CGPoint(x: 512, y: tileRect.minY),
    options: []
)
ctx.restoreGState()

// 2px 半透明白色内高光描边（微微内缩 1px 保证贴合圆角内沿）
ctx.saveGState()
let innerBorderRect = tileRect.insetBy(dx: 1, dy: 1)
let innerBorderPath = CGPath(
    roundedRect: innerBorderRect,
    cornerWidth: tileRadius - 1,
    cornerHeight: tileRadius - 1,
    transform: nil
)
ctx.addPath(tilePath)
ctx.clip()
ctx.addPath(innerBorderPath)
ctx.setStrokeColor(rgba(0xFFFFFF, 0.85))
ctx.setLineWidth(2)
ctx.strokePath()
// 底边极细微暗轮廓，让浅底图标在浅色 Dock 上也有清晰边线
ctx.addPath(tilePath)
ctx.setStrokeColor(rgba(0x0F172A, 0.08))
ctx.setLineWidth(2)
ctx.strokePath()
ctx.restoreGState()

// 2. 居中初代精灵球（球心 512,512，半径 304）
let center = CGPoint(x: 512, y: 512)
let ballRadius: CGFloat = 304
let ballRect = CGRect(
    x: center.x - ballRadius,
    y: center.y - ballRadius,
    width: ballRadius * 2,
    height: ballRadius * 2
)
let ballPath = CGPath(ellipseIn: ballRect, transform: nil)
let strokeColor = rgba(0x1C1F26)

// 柔和球体落影
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 32, color: rgba(0x0F172A, 0.24))
ctx.addPath(ballPath)
ctx.setFillColor(strokeColor)
ctx.fillPath()
ctx.restoreGState()

// 球体内部裁剪绘制
ctx.saveGState()
ctx.addPath(ballPath)
ctx.clip()

// 2a. 上半球（红色）：CoreGraphics 原点在左下角，y >= 512 为上半部
ctx.saveGState()
ctx.clip(to: CGRect(x: 0, y: 512, width: size, height: 512))
let redGrad = makeRadialGradient(
    [rgba(0xFF6B6B), rgba(0xE52521), rgba(0xB31317)],
    [0.0, 0.48, 1.0]
)
ctx.drawRadialGradient(
    redGrad,
    startCenter: CGPoint(x: 420, y: 660),
    startRadius: 20,
    endCenter: CGPoint(x: 512, y: 560),
    endRadius: 360,
    options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
)
// 上半球边缘轻微暗角增加球体感
let topRimGrad = makeRadialGradient(
    [rgba(0x000000, 0.0), rgba(0x000000, 0.0), rgba(0x450A0A, 0.28)],
    [0.0, 0.72, 1.0]
)
ctx.drawRadialGradient(
    topRimGrad,
    startCenter: CGPoint(x: 470, y: 590),
    startRadius: 0,
    endCenter: center,
    endRadius: ballRadius + 10,
    options: [.drawsAfterEndLocation]
)
ctx.restoreGState()

// 2b. 下半球（白色）：y <= 512 为下半部
ctx.saveGState()
ctx.clip(to: CGRect(x: 0, y: 0, width: size, height: 512))
let whiteGrad = makeRadialGradient(
    [rgba(0xFFFFFF), rgba(0xF4F6F9), rgba(0xCBD5E1)],
    [0.0, 0.56, 1.0]
)
ctx.drawRadialGradient(
    whiteGrad,
    startCenter: CGPoint(x: 460, y: 440),
    startRadius: 24,
    endCenter: CGPoint(x: 525, y: 475),
    endRadius: 350,
    options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
)
ctx.restoreGState()

// 2c. 球面高光（位于左上红色半球区域）
ctx.saveGState()
ctx.translateBy(x: 388, y: 675)
ctx.rotate(by: 28.0 * .pi / 180.0)
let highlightRect = CGRect(x: -78, y: -36, width: 156, height: 72)
let highlightPath = CGPath(ellipseIn: highlightRect, transform: nil)
ctx.addPath(highlightPath)
ctx.setFillColor(rgba(0xFFFFFF, 0.52))
ctx.fillPath()
ctx.restoreGState()

// 高光核心更亮的小椭圆
ctx.saveGState()
ctx.translateBy(x: 378, y: 682)
ctx.rotate(by: 28.0 * .pi / 180.0)
let coreHighlightRect = CGRect(x: -44, y: -17, width: 88, height: 34)
let coreHighlightPath = CGPath(ellipseIn: coreHighlightRect, transform: nil)
ctx.addPath(coreHighlightPath)
ctx.setFillColor(rgba(0xFFFFFF, 0.55))
ctx.fillPath()
ctx.restoreGState()

// 左上主高光下方附近的柔和次级反光点（与主高光留出轻微呼吸间距）
ctx.saveGState()
let dotRect = CGRect(x: 298, y: 580, width: 30, height: 30)
ctx.addPath(CGPath(ellipseIn: dotRect, transform: nil))
ctx.setFillColor(rgba(0xFFFFFF, 0.44))
ctx.fillPath()
ctx.restoreGState()

// 2d. 中间黑色腰带（y: 476...548，高度 72px）
ctx.setFillColor(strokeColor)
ctx.fill(CGRect(x: center.x - ballRadius - 10, y: 476, width: (ballRadius + 10) * 2, height: 72))

ctx.restoreGState() // 结束球体裁剪

// 3. 外圈深黑描边（半径 304，线宽 28px）
ctx.saveGState()
ctx.addPath(ballPath)
ctx.setStrokeColor(strokeColor)
ctx.setLineWidth(28)
ctx.strokePath()
ctx.restoreGState()

// 4. 中央三层按钮（球心 512,512）
// 外层黑色底座圆：半径 102
let outerBtnRect = CGRect(x: center.x - 102, y: center.y - 102, width: 204, height: 204)
ctx.saveGState()
ctx.addPath(CGPath(ellipseIn: outerBtnRect, transform: nil))
ctx.setFillColor(strokeColor)
ctx.fillPath()
ctx.restoreGState()

// 中层纯白环：半径 66（径向渐变 #FFFFFF -> #E2E8F0）
let midBtnRadius: CGFloat = 66
let midBtnRect = CGRect(
    x: center.x - midBtnRadius,
    y: center.y - midBtnRadius,
    width: midBtnRadius * 2,
    height: midBtnRadius * 2
)
let midBtnPath = CGPath(ellipseIn: midBtnRect, transform: nil)
ctx.saveGState()
ctx.addPath(midBtnPath)
ctx.clip()
let midGrad = makeRadialGradient([rgba(0xFFFFFF), rgba(0xE2E8F0)], [0.0, 1.0])
ctx.drawRadialGradient(
    midGrad,
    startCenter: CGPoint(x: 496, y: 530),
    startRadius: 4,
    endCenter: center,
    endRadius: midBtnRadius,
    options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
)
ctx.restoreGState()

// 内层按压圆扣：半径 42（填充 #F8FAFC，描边 #94A3B8，线宽 6px）
let innerBtnRadius: CGFloat = 42
let innerBtnRect = CGRect(
    x: center.x - innerBtnRadius,
    y: center.y - innerBtnRadius,
    width: innerBtnRadius * 2,
    height: innerBtnRadius * 2
)
let innerBtnPath = CGPath(ellipseIn: innerBtnRect, transform: nil)
ctx.saveGState()
ctx.addPath(innerBtnPath)
ctx.setFillColor(rgba(0xF8FAFC))
ctx.fillPath()
ctx.addPath(innerBtnPath)
ctx.setStrokeColor(rgba(0x94A3B8))
ctx.setLineWidth(6)
ctx.strokePath()
ctx.restoreGState()

ctx.flush()

// 写入 build/icon.png
let scriptURL = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL
let projectRoot = scriptURL.deletingLastPathComponent().deletingLastPathComponent()
let buildDir = projectRoot.appendingPathComponent("build", isDirectory: true)
let outputURL = buildDir.appendingPathComponent("icon.png")

do {
    try FileManager.default.createDirectory(at: buildDir, withIntermediateDirectories: true)
    guard let pngData = bitmap.representation(using: .png, properties: [:]) else {
        fputs("错误：PNG 编码失败\n", stderr)
        exit(1)
    }
    try pngData.write(to: outputURL, options: .atomic)
    print("已生成客户端图标：\(outputURL.path) (\(bitmap.pixelsWide)x\(bitmap.pixelsHigh), \(pngData.count) 字节)")
} catch {
    fputs("错误：写入图标失败：\(error)\n", stderr)
    exit(1)
}
