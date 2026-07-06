import AVFoundation
import Foundation
import QuartzCore
import React
import UIKit
import Vision

@objc(AppleVisionPoseProvider)
final class AppleVisionPoseProvider: RCTEventEmitter {
  private let providerName = "AppleVisionPoseProvider"
  private let providerVersion = "0.7.0"
  private let minTrackingConfidence = 0.55
  private let minJointConfidence: VNConfidence = 0.2
  private let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "live-ai-fitness.apple-vision-pose")
  private let sequenceHandler = VNSequenceRequestHandler()
  private var isRunning = false
  private var isProcessingFrame = false
  private var frameCount = 0
  private var emittedFrameCount = 0
  private var droppedFrameCount = 0
  private var lowConfidenceFrameCount = 0
  private var staleFrameCount = 0
  private var latencyTotalMs = 0.0
  private var maxLatencyMs = 0.0
  private var firstFrameAtMs: Int64?
  private var lastFrameAtMs: Int64?
  private var recentFrameIntervalsMs: [Int64] = []
  private var missingJointCounts: [String: Int] = [:]
  private var lastFailureReason: String?
  private var latestStatus: [String: Any] = [
    "providerName": "AppleVisionPoseProvider",
    "providerVersion": "0.7.0",
    "platform": "ios",
    "status": "idle",
    "cameraPermissionGranted": false,
    "trackingActive": false,
    "fullBodyVisible": false,
    "confidence": 0,
    "missingParts": ["Head", "Shoulders", "Hips", "Knees", "Feet"],
    "failureReason": "camera_inactive",
    "diagnostics": [:]
  ]

  override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String]! {
    return ["AppleVisionPoseFrame", "AppleVisionPoseStatus"]
  }

  @objc(startSession:rejecter:)
  func startSession(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
      guard let self else { return }
      guard granted else {
        self.lastFailureReason = "permission_denied"
        self.updateStatus([
          "status": "error",
          "cameraPermissionGranted": false,
          "trackingActive": false,
          "fullBodyVisible": false,
          "confidence": 0,
          "missingParts": ["Camera"],
          "failureReason": "permission_denied",
          "message": "Camera permission was denied."
        ])
        reject("camera_permission_denied", "Camera permission was denied.", nil)
        return
      }

      self.queue.async {
        do {
          self.resetDiagnostics()
          try self.configureSession()
          self.session.startRunning()
          self.isRunning = true
          self.updateStatus([
            "status": "camera_ready",
            "cameraPermissionGranted": true,
            "trackingActive": false,
            "fullBodyVisible": false,
            "confidence": 0,
            "missingParts": ["Head", "Shoulders", "Hips", "Knees", "Feet"],
            "failureReason": "missing_critical_joints",
            "message": "Camera ready. Waiting for Apple Vision body lock."
          ])
          resolve(true)
        } catch {
          self.lastFailureReason = "native_error"
          self.updateStatus([
            "status": "error",
            "cameraPermissionGranted": true,
            "trackingActive": false,
            "fullBodyVisible": false,
            "confidence": 0,
            "missingParts": ["Camera"],
            "failureReason": "native_error",
            "message": error.localizedDescription
          ])
          reject("apple_vision_start_failed", error.localizedDescription, error)
        }
      }
    }
  }

  @objc(stopSession:rejecter:)
  func stopSession(resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    queue.async {
      if self.session.isRunning {
        self.session.stopRunning()
      }
      self.isRunning = false
      self.updateStatus([
        "status": "idle",
        "trackingActive": false,
        "fullBodyVisible": false,
        "confidence": 0,
        "missingParts": ["Head", "Shoulders", "Hips", "Knees", "Feet"],
        "failureReason": "camera_inactive",
        "message": "Apple Vision pose provider stopped."
      ])
      resolve(true)
    }
  }

  @objc(getStatus:rejecter:)
  func getStatus(resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    resolve(latestStatus)
  }

  private func configureSession() throws {
    guard !isRunning else { return }
    session.beginConfiguration()
    session.sessionPreset = .medium
    session.inputs.forEach { session.removeInput($0) }
    session.outputs.forEach { session.removeOutput($0) }

    guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front) else {
      throw NSError(domain: "AppleVisionPoseProvider", code: 1, userInfo: [NSLocalizedDescriptionKey: "Front camera is not available."])
    }

    let input = try AVCaptureDeviceInput(device: camera)
    guard session.canAddInput(input) else {
      throw NSError(domain: "AppleVisionPoseProvider", code: 2, userInfo: [NSLocalizedDescriptionKey: "Cannot attach front camera input."])
    }
    session.addInput(input)

    let output = AVCaptureVideoDataOutput()
    output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    output.alwaysDiscardsLateVideoFrames = true
    output.setSampleBufferDelegate(self, queue: queue)
    guard session.canAddOutput(output) else {
      throw NSError(domain: "AppleVisionPoseProvider", code: 3, userInfo: [NSLocalizedDescriptionKey: "Cannot attach camera frame output."])
    }
    session.addOutput(output)
    if let connection = output.connection(with: .video) {
      if connection.isVideoOrientationSupported {
        connection.videoOrientation = .portrait
      }
      if connection.isVideoMirroringSupported {
        connection.isVideoMirrored = true
      }
    }
    session.commitConfiguration()
  }

  private func updateStatus(_ status: [String: Any]) {
    latestStatus.merge(status) { _, new in new }
    latestStatus["providerName"] = providerName
    latestStatus["providerVersion"] = providerVersion
    latestStatus["platform"] = "ios"
    latestStatus["diagnostics"] = diagnosticsPayload()
    sendEvent(withName: "AppleVisionPoseStatus", body: latestStatus)
  }

  private func emitPose(_ observation: VNHumanBodyPoseObservation, timestampMs: Int64, frameStartedAtMs: Int64) {
    guard let points = try? observation.recognizedPoints(.all) else { return }
    let mapped = mapLandmarks(points)
    let confidenceValues = mapped.compactMap { ($0.value as? [String: Any])?["confidence"] as? Double }
    let confidence = confidenceValues.isEmpty ? 0 : confidenceValues.reduce(0, +) / Double(confidenceValues.count)
    let missingParts = missingBodyParts(mapped)
    let failureReason = poseFailureReason(confidence: confidence, missingParts: missingParts)
    let latencyMs = Double(max(0, currentTimeMs() - frameStartedAtMs))
    recordFrameDiagnostics(confidence: confidence, latencyMs: latencyMs, timestampMs: timestampMs, missingParts: missingParts, failureReason: failureReason)

    updateStatus([
      "status": "tracking",
      "cameraPermissionGranted": true,
      "trackingActive": confidence >= minTrackingConfidence && missingParts.count <= 1,
      "fullBodyVisible": missingParts.isEmpty && confidence >= minTrackingConfidence,
      "confidence": confidence,
      "missingParts": missingParts,
      "failureReason": failureReason ?? NSNull(),
      "message": failureReason == nil ? "Apple Vision pose tracking active." : "Apple Vision is checking body visibility."
    ])

    sendEvent(withName: "AppleVisionPoseFrame", body: [
      "timestampMs": timestampMs,
      "landmarks": mapped,
      "orientation": "portrait",
      "mirrored": true,
      "diagnostics": diagnosticsPayload()
    ])
  }

  private func emitTrackingFailureFrame(timestampMs: Int64, frameStartedAtMs: Int64, reason: String, missingParts: [String]) {
    let latencyMs = Double(max(0, currentTimeMs() - frameStartedAtMs))
    recordFrameDiagnostics(confidence: 0, latencyMs: latencyMs, timestampMs: timestampMs, missingParts: missingParts, failureReason: reason)
    updateStatus([
      "status": "camera_ready",
      "cameraPermissionGranted": true,
      "trackingActive": false,
      "fullBodyVisible": false,
      "confidence": 0,
      "missingParts": missingParts,
      "failureReason": reason,
      "message": "Body pose is not reliable yet."
    ])
    sendEvent(withName: "AppleVisionPoseFrame", body: [
      "timestampMs": timestampMs,
      "landmarks": [:],
      "orientation": "portrait",
      "mirrored": true,
      "diagnostics": diagnosticsPayload()
    ])
  }

  private func mapLandmarks(_ points: [VNHumanBodyPoseObservation.JointName: VNRecognizedPoint]) -> [String: Any] {
    let pairs: [(String, VNHumanBodyPoseObservation.JointName)] = [
      ("nose", .nose),
      ("leftShoulder", .leftShoulder),
      ("rightShoulder", .rightShoulder),
      ("leftElbow", .leftElbow),
      ("rightElbow", .rightElbow),
      ("leftWrist", .leftWrist),
      ("rightWrist", .rightWrist),
      ("leftHip", .leftHip),
      ("rightHip", .rightHip),
      ("leftKnee", .leftKnee),
      ("rightKnee", .rightKnee),
      ("leftAnkle", .leftAnkle),
      ("rightAnkle", .rightAnkle)
    ]

    var result: [String: Any] = [:]
    for (name, joint) in pairs {
      guard let point = points[joint], point.confidence >= minJointConfidence else { continue }
      result[name] = [
        "x": clampUnit(Double(point.location.x)),
        "y": clampUnit(Double(1 - point.location.y)),
        "z": 0,
        "confidence": Double(point.confidence)
      ]
    }
    return result
  }

  private func missingBodyParts(_ landmarks: [String: Any]) -> [String] {
    var missing: [String] = []
    if landmarks["nose"] == nil { missing.append("Head") }
    if landmarks["leftShoulder"] == nil || landmarks["rightShoulder"] == nil { missing.append("Shoulders") }
    if landmarks["leftHip"] == nil || landmarks["rightHip"] == nil { missing.append("Hips") }
    if landmarks["leftKnee"] == nil || landmarks["rightKnee"] == nil { missing.append("Knees") }
    if landmarks["leftAnkle"] == nil || landmarks["rightAnkle"] == nil { missing.append("Feet") }
    return missing
  }

  private func poseFailureReason(confidence: Double, missingParts: [String]) -> String? {
    if missingParts.count > 0 {
      return "missing_critical_joints"
    }
    if confidence < minTrackingConfidence {
      return "low_confidence"
    }
    return nil
  }

  private func resetDiagnostics() {
    isProcessingFrame = false
    frameCount = 0
    emittedFrameCount = 0
    droppedFrameCount = 0
    lowConfidenceFrameCount = 0
    staleFrameCount = 0
    latencyTotalMs = 0
    maxLatencyMs = 0
    firstFrameAtMs = nil
    lastFrameAtMs = nil
    recentFrameIntervalsMs = []
    missingJointCounts = [:]
    lastFailureReason = nil
  }

  private func recordFrameDiagnostics(confidence: Double, latencyMs: Double, timestampMs: Int64, missingParts: [String], failureReason: String?) {
    if firstFrameAtMs == nil {
      firstFrameAtMs = timestampMs
    }
    if let lastFrameAtMs {
      recentFrameIntervalsMs.append(max(0, timestampMs - lastFrameAtMs))
      if recentFrameIntervalsMs.count > 20 {
        recentFrameIntervalsMs.removeFirst()
      }
    }
    lastFrameAtMs = timestampMs
    frameCount += 1
    emittedFrameCount += 1
    latencyTotalMs += latencyMs
    maxLatencyMs = max(maxLatencyMs, latencyMs)
    if confidence < minTrackingConfidence {
      lowConfidenceFrameCount += 1
    }
    for part in missingParts {
      missingJointCounts[part] = (missingJointCounts[part] ?? 0) + 1
    }
    if let failureReason {
      lastFailureReason = failureReason
    }
  }

  private func diagnosticsPayload() -> [String: Any] {
    let nowMs = currentTimeMs()
    let elapsedMs = max(1, nowMs - (firstFrameAtMs ?? nowMs))
    let intervalAverage = recentFrameIntervalsMs.isEmpty
      ? Double(elapsedMs) / Double(max(1, frameCount))
      : Double(recentFrameIntervalsMs.reduce(0, +)) / Double(recentFrameIntervalsMs.count)
    let averageFps = intervalAverage > 0 ? min(60, 1000 / intervalAverage) : 0
    let averageLatencyMs = frameCount > 0 ? latencyTotalMs / Double(frameCount) : 0
    return [
      "providerName": providerName,
      "providerVersion": providerVersion,
      "platform": "ios",
      "permissionState": latestStatus["cameraPermissionGranted"] as? Bool == true ? "granted" : "unknown",
      "cameraActive": isRunning,
      "frameCount": frameCount,
      "emittedFrameCount": emittedFrameCount,
      "droppedFrameCount": droppedFrameCount,
      "lowConfidenceFrameCount": lowConfidenceFrameCount,
      "staleFrameCount": staleFrameCount,
      "missingJointCounts": missingJointCounts,
      "averageFps": round(averageFps * 10) / 10,
      "averageLatencyMs": round(averageLatencyMs),
      "maxLatencyMs": round(maxLatencyMs),
      "lastFrameTimestampMs": lastFrameAtMs ?? 0,
      "lastFrameAgeMs": lastFrameAtMs == nil ? 0 : max(0, nowMs - (lastFrameAtMs ?? nowMs)),
      "lastFailureReason": lastFailureReason ?? "",
      "thermalState": thermalStateText(),
      "startedAtMs": firstFrameAtMs ?? nowMs,
      "updatedAtMs": nowMs,
      "recentFrameIntervalsMs": recentFrameIntervalsMs
    ]
  }

  private func thermalStateText() -> String {
    switch ProcessInfo.processInfo.thermalState {
    case .nominal: return "nominal"
    case .fair: return "fair"
    case .serious: return "serious"
    case .critical: return "critical"
    @unknown default: return "unknown"
    }
  }

  private func currentTimeMs() -> Int64 {
    return Int64(CACurrentMediaTime() * 1000)
  }

  private func clampUnit(_ value: Double) -> Double {
    return min(1, max(0, value))
  }
}

extension AppleVisionPoseProvider: AVCaptureVideoDataOutputSampleBufferDelegate {
  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    if isProcessingFrame {
      droppedFrameCount += 1
      lastFailureReason = "low_fps"
      updateStatus([
        "status": "camera_ready",
        "trackingActive": false,
        "fullBodyVisible": false,
        "failureReason": "low_fps",
        "message": "Pose processing is catching up."
      ])
      return
    }

    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    isProcessingFrame = true
    let frameStartedAtMs = currentTimeMs()
    let timestampMs = max(frameStartedAtMs, Int64(CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds * 1000))
    let request = VNDetectHumanBodyPoseRequest { [weak self] request, _ in
      guard let self else { return }
      defer { self.isProcessingFrame = false }
      guard let observation = request.results?.first as? VNHumanBodyPoseObservation else {
        self.emitTrackingFailureFrame(
          timestampMs: timestampMs,
          frameStartedAtMs: frameStartedAtMs,
          reason: "missing_critical_joints",
          missingParts: ["Head", "Shoulders", "Hips", "Knees", "Feet"]
        )
        return
      }
      self.emitPose(observation, timestampMs: timestampMs, frameStartedAtMs: frameStartedAtMs)
    }

    do {
      try sequenceHandler.perform([request], on: pixelBuffer, orientation: imageOrientation())
    } catch {
      isProcessingFrame = false
      lastFailureReason = "native_error"
      updateStatus([
        "status": "error",
        "trackingActive": false,
        "fullBodyVisible": false,
        "failureReason": "native_error",
        "message": error.localizedDescription
      ])
    }
  }

  private func imageOrientation() -> CGImagePropertyOrientation {
    switch UIDevice.current.orientation {
    case .landscapeLeft:
      return .upMirrored
    case .landscapeRight:
      return .downMirrored
    case .portraitUpsideDown:
      return .rightMirrored
    default:
      return .leftMirrored
    }
  }
}
