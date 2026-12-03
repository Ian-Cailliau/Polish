package app.polski.boox

import android.util.Log
import com.google.mlkit.common.MlKitException
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizer
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions
import com.google.mlkit.vision.digitalink.recognition.Ink
import com.google.mlkit.vision.digitalink.recognition.RecognitionContext
import com.google.mlkit.vision.digitalink.recognition.WritingArea
import java.util.concurrent.ConcurrentHashMap

/** A recognised candidate: the text and, where the model gives one, its score. */
class Candidate(val text: String, val score: Float?)

/**
 * Google ML Kit Digital Ink Recognition, on-device. The model of a language (Polish: "pl") is
 * downloaded once (about 20 MB, from Google's servers) and then works offline.
 * States: unsupported, checking, downloading, ready, failed. All callbacks on the main thread.
 */
class InkRecognizer(private val onState: (lang: String, state: String) -> Unit) {
    private val manager = RemoteModelManager.getInstance()
    private val models = HashMap<String, DigitalInkRecognitionModel>()
    private val recognizers = HashMap<String, DigitalInkRecognizer>()
    private val states = ConcurrentHashMap<String, String>()

    fun state(lang: String): String = states[lang] ?: "unknown"

    private fun setState(lang: String, state: String) {
        states[lang] = state
        onState(lang, state)
    }

    private fun model(lang: String): DigitalInkRecognitionModel? {
        models[lang]?.let { return it }
        val id = try {
            DigitalInkRecognitionModelIdentifier.fromLanguageTag(lang)
        } catch (e: MlKitException) {
            null
        } ?: return null
        return DigitalInkRecognitionModel.builder(id).build().also { models[lang] = it }
    }

    /** Makes sure the model is on the device; downloads it if not (any network). */
    fun ensure(lang: String) {
        val m = model(lang) ?: return setState(lang, "unsupported")
        when (states[lang]) {
            "ready", "checking", "downloading" -> return
        }
        setState(lang, "checking")
        manager.isModelDownloaded(m)
            .addOnSuccessListener { have -> if (have == true) setState(lang, "ready") else download(lang, m) }
            .addOnFailureListener { download(lang, m) }
    }

    private fun download(lang: String, m: DigitalInkRecognitionModel) {
        setState(lang, "downloading")
        manager.download(m, DownloadConditions.Builder().build())
            .addOnSuccessListener { setState(lang, "ready") }
            .addOnFailureListener { e ->
                Log.w(TAG, "model download failed for $lang: ${e.message}")
                setState(lang, "failed")
            }
    }

    private fun recognizer(lang: String, m: DigitalInkRecognitionModel): DigitalInkRecognizer =
        recognizers.getOrPut(lang) {
            DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(m).build())
        }

    /**
     * Recognises [strokes] (pad pixels) written in a [width] × [height] area. [preContext] is the
     * text just before the box (up to 20 characters), which helps with word boundaries.
     * Calls back with the ranked candidates, or with an error code.
     */
    fun recognize(
        lang: String,
        strokes: List<List<InkPoint>>,
        width: Float,
        height: Float,
        preContext: String,
        done: (candidates: List<Candidate>, error: String?) -> Unit,
    ) {
        val m = model(lang) ?: return done(emptyList(), "unsupported-language")
        if (states[lang] != "ready") {
            ensure(lang)
            return done(emptyList(), "model-not-ready")
        }
        val ink = Ink.builder()
        for (stroke in strokes) {
            if (stroke.isEmpty()) continue
            val sb = Ink.Stroke.builder()
            for (p in stroke) sb.addPoint(Ink.Point.create(p.x, p.y, p.t))
            ink.addStroke(sb.build())
        }
        val context = RecognitionContext.builder()
            .setPreContext(preContext.takeLast(20))
            .setWritingArea(WritingArea(width, height))
            .build()
        recognizer(lang, m).recognize(ink.build(), context)
            .addOnSuccessListener { result ->
                done(result.candidates.map { Candidate(it.text, it.score) }, null)
            }
            .addOnFailureListener { e ->
                Log.w(TAG, "recognition failed: ${e.message}")
                done(emptyList(), "recognition-failed")
            }
    }

    fun close() {
        for (r in recognizers.values) r.close()
        recognizers.clear()
    }

    private companion object {
        const val TAG = "PolskiInk"
    }
}
