import AVFoundation
import Foundation
import QuartzCore
import React
import Vision

@objc(AppleVisionPoseProvider)
final class AppleVisionPoseProvider: RCTEventEmitter {
  private let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "live-ai-fitness.apple-vision-pose")
  private let sequenceHandler = VNSequenceRequestHandler()
  private var isRunning = false
  private var latestStatus: [String: Any] = [
    "status": "idle",
    "cameraPermissionGranted": false,
    "trackingActive": false,
    "fullBodyVisible": false,
    "confidence": 0,
    "missingParts": ["Head", "Shoulders", "Hips", "Knees", "Feet"]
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
        self.updateStatus([
          "status": "error",
          "cameraPermissionGranted": false,
          "trackingActive": false,
          "fullBodyVisible": false,
          "confidence": 0,
          "missingParts": ["Camera"]
        ])
        reject("camera_permission_denied", "Camera permission was denied.", nil)
        return
      }

      self.queue.async {
        do {
          try self.configureSession()
          self.session.startRunning()
          self.isRunning = true
          self.updateStatus([
            "status": "camera_ready",
            "cameraPermissionGranted": true,
            "trackingActive": false,
            "fullBodyVisible": false,
            "confidence": 0,
            "missingParts": ["Head", "Shoulders", "Hips", "Knees", "Feet"]
          ])
          resolve(true)
        } catch {
          self.updateStatus([
            "status": "error",
            "cameraPermissionGranted": true,
            "trackingActive": false,
            "fullBodyVisible": false,
            "confidence": 0,
            "missingParts": ["Camera"]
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
        "missingParts": ["Head", "Shoulders", "Hips", "Knees", "Feet"]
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
    session.commitConfiguration()
  }

  private func updateStatus(_ status: [String: Any]) {
    latestStatus.merge(status) { _, new in new }
    sendEvent(withName: "AppleVisionPoseStatus", body: latestStatus)
  }

  private func emitPose(_ observation: VNHumanBodyPoseObservation, timestampMs: Int64) {
    guard let points = try? observation.recognizedPoints(.all) else { return }
    let mapped = mapLandmarks(points)
    let confidenceValues = mapped.compactMap { ($0.value as? [String: Any])?["confidence"] as? Double }
    let confidence = confidenceValues.isEmpty ? 0 : confidenceValues.reduce(0, +) / Double(confidenceValues.count)
    let missingParts = missingBodyParts(mapped)

    updateStatus([
      "status": "tracking",
      "cameraPermissionGranted": true,
      "trackingActive": confidence >= 0.55,
      "fullBodyVisible": missingParts.isEmpty && confidence >= 0.55,
      "confidence": confidence,
      "missingParts": missingParts
    ])

    sendEvent(withName: "AppleVisionPoseFrame", body: [
      "timestampMs": timestampMs,
      "landmarks": mapped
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
      guard let point = points[joint], point.confidence >= 0.2 else { continue }
      result[name] = [
        "x": point.location.x,
        "y": 1 - point.location.y,
        "z": 0,
        "confidence": point.confidence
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
}

extension AppleVisionPoseProvider: AVCaptureVideoDataOutputSampleBufferDelegate {
  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    let request = VNDetectHumanBodyPoseRequest { [weak self] request, _ in
      guard let self else { return }
      guard let observation = request.results?.first as? VNHumanBodyPoseObservation else {
        self.updateStatus([
          "status": "tracking",
          "trackingActive": false,
          "fullBodyVisible": false,
          "confidence": 0,
          "missingParts": ["Head", "Shoulders", "Hips", "Knees", "Feet"]
        ])
        return
      }
      let timestampMs = Int64(CACurrentMediaTime() * 1000)
      self.emitPose(observation, timestampMs: timestampMs)
    }

    do {
      try sequenceHandler.perform([request], on: pixelBuffer, orientation: .leftMirrored)
    } catch {
      updateStatus([
        "status": "error",
        "trackingActive": false,
        "message": error.localizedDescription
      ])
    }
  }
}
