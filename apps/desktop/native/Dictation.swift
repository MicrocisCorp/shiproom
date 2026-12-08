import AVFoundation
import Foundation
import Speech

// The parent owns this process for one recording. Closing the pipe releases the microphone.
func emit(_ data: [String: String]) {
    let json = try! JSONSerialization.data(withJSONObject: data)
    FileHandle.standardOutput.write(json + Data([10]))
}

func fail(_ message: String) -> Never {
    emit(["type": "error", "message": message])
    exit(1)
}

let recognizer = SFSpeechRecognizer()
let engine = AVAudioEngine()
let request = SFSpeechAudioBufferRecognitionRequest()
var task: SFSpeechRecognitionTask?
var finishing = false
var lastWords = ""

func stop() {
    guard !finishing else { return }
    finishing = true
    guard engine.isRunning else { exit(0) }
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    request.endAudio()
    // Some recognizers never send a final callback for silence.
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
        emit(["type": "final", "text": lastWords])
        exit(0)
    }
}

func start() {
    guard let recognizer = recognizer, recognizer.isAvailable,
          recognizer.supportsOnDeviceRecognition else {
        fail("On-device dictation is unavailable for your current language. Use your Mac’s Dictation keyboard shortcut, or choose another language in Keyboard settings.")
    }
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
        fail("No microphone is available. Choose an input device in Sound settings.")
    }
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
        request.append(buffer)
    }
    do { try engine.start() } catch { fail("Couldn’t start the microphone. Check your input device in Sound settings.") }
    task = recognizer.recognitionTask(with: request) { result, error in
        DispatchQueue.main.async {
            if let result = result {
                lastWords = result.bestTranscription.formattedString
                emit(["type": result.isFinal ? "final" : "partial", "text": lastWords])
                if result.isFinal { exit(0) }
            }
            if error != nil {
                if finishing { emit(["type": "final", "text": lastWords]); exit(0) }
                fail("Dictation ended. Check your microphone and try again.")
            }
        }
    }
    emit(["type": "recording"])
}

FileHandle.standardInput.readabilityHandler = { pipe in
    let data = pipe.availableData
    DispatchQueue.main.async {
        if data.isEmpty { exit(0) }
        stop()
    }
}
AVCaptureDevice.requestAccess(for: .audio) { allowed in
    guard allowed else { fail("Allow Shiproom to use the microphone in System Settings → Privacy & Security → Microphone.") }
    SFSpeechRecognizer.requestAuthorization { status in
        guard status == .authorized else { fail("Allow Shiproom in System Settings → Privacy & Security → Speech Recognition.") }
        DispatchQueue.main.async { start() }
    }
}
RunLoop.main.run()
