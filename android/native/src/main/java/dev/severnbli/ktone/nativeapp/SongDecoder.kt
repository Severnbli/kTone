package dev.severnbli.ktone.nativeapp

import android.content.ContentResolver
import android.content.Context
import android.content.res.AssetFileDescriptor
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.SystemClock
import android.provider.OpenableColumns
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CancellationException
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt
import kotlin.math.roundToLong

data class SongInfo(val uri: Uri, val name: String, val durationMs: Long)
data class SongClip(val samples: ShortArray, val sampleRate: Int)

internal object SongDecoder {
    private const val PREROLL_US = 300_000L

    fun inspect(context: Context, uri: Uri): SongInfo = withTrack(context, uri) { _, format ->
        val durationMs = if (format.containsKey(MediaFormat.KEY_DURATION)) {
            (format.getLong(MediaFormat.KEY_DURATION) / 1000.0).roundToLong()
        } else 0L
        val length = durationMs.takeIf { it > 0 } ?: metadataDuration(context, uri)
        if (length <= 0) throw IOException("Unknown audio duration")
        SongInfo(uri, displayName(context, uri), length)
    }

    fun decode(context: Context, song: SongInfo, startMs: Long, endMs: Long, active: () -> Boolean): SongClip {
        require(startMs >= 0 && endMs <= song.durationMs && endMs - startMs in 1..PhraseExercise.MAX_SEGMENT_MS)
        checkActive(active)
        return withTrack(context, song.uri) { extractor, format ->
            val firstUs = extractor.sampleTime.coerceAtLeast(0L)
            val startUs = firstUs + startMs * 1000
            val endUs = firstUs + endMs * 1000
            extractor.seekTo(maxOf(firstUs, startUs - PREROLL_US), MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
            val clip = ClipWriter(startUs, endUs)
            readPcm(extractor, format, clip, active)
            clip.finish()
        }
    }

    /** Linear full-scale peaks. Each bin covers the same fraction of the source song's timeline. */
    fun waveform(context: Context, song: SongInfo, active: () -> Boolean): FloatArray {
        checkActive(active)
        return withTrack(context, song.uri) { extractor, format ->
            val firstUs = extractor.sampleTime.coerceAtLeast(0L)
            val durationUs = Math.multiplyExact(song.durationMs, 1000L)
            val peaks = WaveformWriter(firstUs, Math.addExact(firstUs, durationUs))
            readPcm(extractor, format, peaks, active)
            peaks.finish()
        }
    }

    private fun readPcm(extractor: MediaExtractor, format: MediaFormat, writer: PcmWriter, active: () -> Boolean) {
        if (format.getString(MediaFormat.KEY_MIME) == MediaFormat.MIMETYPE_AUDIO_RAW) {
            decodeRaw(extractor, format, writer, active)
        } else {
            decodeCompressed(extractor, format, writer, active)
        }
        checkActive(active)
    }

    private fun displayName(context: Context, uri: Uri): String {
        val fallback = uri.lastPathSegment.orEmpty().substringAfterLast('/')
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return fallback
        // Some document providers can open a file but do not expose its display name.
        return try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                val index = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0 && it.moveToFirst()) it.getString(index)?.takeIf(String::isNotBlank) else null
            } ?: fallback
        } catch (_: RuntimeException) {
            fallback
        }
    }

    private fun <T> withTrack(context: Context, uri: Uri, block: (MediaExtractor, MediaFormat) -> T): T {
        if (uri.scheme !in listOf(ContentResolver.SCHEME_CONTENT, ContentResolver.SCHEME_FILE)) {
            throw IOException("Expected a local audio document")
        }
        val extractor = MediaExtractor()
        try {
            val asset = context.contentResolver.openAssetFileDescriptor(uri, "r") ?: throw IOException("Cannot open audio")
            asset.use {
                if (it.declaredLength != AssetFileDescriptor.UNKNOWN_LENGTH) {
                    extractor.setDataSource(it.fileDescriptor, it.startOffset, it.declaredLength)
                } else {
                    extractor.setDataSource(it.fileDescriptor)
                }
            }
            for (index in 0 until extractor.trackCount) {
                val format = extractor.getTrackFormat(index)
                if (format.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
                    extractor.selectTrack(index)
                    return block(extractor, format)
                }
            }
            throw IOException("No audio track found")
        } finally {
            extractor.release()
        }
    }

    private fun metadataDuration(context: Context, uri: Uri): Long {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, uri)
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0
        } finally {
            retriever.release()
        }
    }

    private fun checkActive(active: () -> Boolean) {
        if (!active()) throw CancellationException("Audio selection changed")
    }

    private fun decodeRaw(extractor: MediaExtractor, format: MediaFormat, writer: PcmWriter, active: () -> Boolean) {
        val capacity = if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
            format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE)
        } else 64 * 1024
        require(capacity in 1..8 * 1024 * 1024)
        val data = ByteBuffer.allocateDirect(capacity).order(ByteOrder.nativeOrder())
        writer.configure(format)
        while (extractor.sampleTrackIndex >= 0 && extractor.sampleTime < writer.endUs) {
            checkActive(active)
            data.clear()
            val size = extractor.readSampleData(data, 0)
            if (size <= 0) break
            data.limit(size).position(0)
            writer.append(data, extractor.sampleTime)
            if (!extractor.advance()) break
        }
    }

    private fun decodeCompressed(extractor: MediaExtractor, format: MediaFormat, writer: PcmWriter, active: () -> Boolean) {
        val codec = MediaCodec.createDecoderByType(requireNotNull(format.getString(MediaFormat.KEY_MIME)))
        try {
            codec.configure(format, null, null, 0)
            codec.start()
            val info = MediaCodec.BufferInfo()
            var inputDone = false
            var lastProgress = SystemClock.elapsedRealtime()
            while (!writer.full) {
                checkActive(active)
                val input = if (inputDone) -1 else codec.dequeueInputBuffer(0)
                if (input >= 0) {
                    val timeUs = extractor.sampleTime
                    val buffer = checkNotNull(codec.getInputBuffer(input))
                    val size = if (extractor.sampleTrackIndex < 0 || timeUs - writer.endUs >= PREROLL_US) -1 else extractor.readSampleData(buffer, 0)
                    inputDone = size < 0
                    if (inputDone) {
                        codec.queueInputBuffer(input, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                    } else {
                        codec.queueInputBuffer(input, 0, size, timeUs, 0)
                        extractor.advance()
                    }
                    lastProgress = SystemClock.elapsedRealtime()
                }
                when (val out = codec.dequeueOutputBuffer(info, 10_000)) {
                    MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> writer.configure(codec.outputFormat)
                    MediaCodec.INFO_TRY_AGAIN_LATER -> {
                        if (SystemClock.elapsedRealtime() - lastProgress > 5_000) throw IOException("Audio decoder stalled")
                    }
                    else -> if (out >= 0) {
                        try {
                            if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                                val data = checkNotNull(codec.getOutputBuffer(out)).order(ByteOrder.nativeOrder())
                                data.limit(info.offset + info.size).position(info.offset)
                                writer.append(data, info.presentationTimeUs)
                            }
                        } finally {
                            codec.releaseOutputBuffer(out, false)
                        }
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
                        lastProgress = SystemClock.elapsedRealtime()
                    }
                }
            }
        } finally {
            codec.release()
        }
    }
}

/** Align decoded buffers with the source clock, skipping codec preroll and overlapping timestamps. */
private abstract class PcmWriter(protected val startUs: Long, val endUs: Long) {
    protected var rate = 0
        private set
    protected var channels = 0
        private set
    private var encoding = 0
    private var bytesPerSample = 0
    protected var frameLimit = 0L
        private set
    protected var nextFrame = 0L
        private set
    val full get() = rate != 0 && nextFrame >= frameLimit

    fun configure(format: MediaFormat) {
        val sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        require(sampleRate in 8_000..192_000 && (rate == 0 || rate == sampleRate))
        rate = sampleRate
        channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        require(channels in 1..32)
        encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
            format.getInteger(MediaFormat.KEY_PCM_ENCODING)
        } else AudioFormat.ENCODING_PCM_16BIT
        bytesPerSample = when (encoding) {
            AudioFormat.ENCODING_PCM_8BIT -> 1
            AudioFormat.ENCODING_PCM_16BIT -> 2
            AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
            AudioFormat.ENCODING_PCM_FLOAT, AudioFormat.ENCODING_PCM_32BIT -> 4
            else -> throw IOException("Unsupported audio sample format")
        }
        frameLimit = ceil((endUs - startUs) * (rate / 1_000_000.0)).toLong()
        configured()
    }

    protected open fun configured() {}

    fun append(data: ByteBuffer, timeUs: Long) {
        check(bytesPerSample > 0)
        val frameBytes = channels * bytesPerSample
        val available = data.remaining() / frameBytes
        val first = ((timeUs - startUs) * (rate / 1_000_000.0)).roundToLong()
        val skip = (nextFrame - first).coerceIn(0, available.toLong()).toInt()
        val start = first + skip
        val stop = minOf(first + available, frameLimit)
        if (start >= stop) return
        data.position(data.position() + skip * frameBytes)
        consume(data, start, stop)
        nextFrame = stop
    }

    protected abstract fun consume(data: ByteBuffer, first: Long, limit: Long)

    protected fun sample(data: ByteBuffer): Int = when (encoding) {
        AudioFormat.ENCODING_PCM_16BIT -> data.short.toInt()
        AudioFormat.ENCODING_PCM_FLOAT -> (data.float.coerceIn(-1f, 1f) * 32767).toInt()
        AudioFormat.ENCODING_PCM_8BIT -> ((data.get().toInt() and 255) - 128) shl 8
        AudioFormat.ENCODING_PCM_32BIT -> data.int shr 16
        else -> {
            data.get() // Low byte of little-endian, packed PCM24.
            data.short.toInt()
        }
    }
}

/** Downmixes and rate-reduces only the selected fragment, for playback and pitch analysis. */
private class ClipWriter(startUs: Long, endUs: Long) : PcmWriter(startUs, endUs) {
    private var outputRate = 0
    private var pcm = ShortArray(0)
    private var bucket = -1
    private var bucketSum = 0
    private var bucketCount = 0

    override fun configured() {
        if (pcm.isEmpty()) {
            outputRate = minOf(rate, 48_000)
            pcm = ShortArray(((endUs - startUs) * outputRate / 1_000_000.0).roundToInt())
        }
    }

    override fun consume(data: ByteBuffer, first: Long, limit: Long) {
        for (frame in first until limit) {
            val index = (frame * outputRate / rate).toInt()
            if (index >= pcm.size) break
            if (index != bucket) {
                finishBucket()
                bucket = index
            }
            var mix = 0
            repeat(channels) { mix += sample(data) }
            bucketSum += mix / channels
            bucketCount++
        }
    }

    private fun finishBucket() {
        if (bucketCount > 0) pcm[bucket] = (bucketSum / bucketCount).toShort()
        bucketSum = 0
        bucketCount = 0
    }

    fun finish(): SongClip {
        if (bucket < 0 || pcm.size - 1 - bucket > outputRate / 10) throw IOException("Incomplete audio fragment")
        finishBucket()
        return SongClip(pcm, outputRate)
    }
}

/** Scans the loudest channel so opposite-polarity stereo does not disappear in the overview. */
private class WaveformWriter(startUs: Long, endUs: Long) : PcmWriter(startUs, endUs) {
    // Short songs need fewer bins to cover them smoothly, even at the minimum input rate.
    private val peaks = FloatArray(((endUs - startUs) / 250L).coerceIn(1, 16_384).toInt())

    override fun consume(data: ByteBuffer, first: Long, limit: Long) {
        val framesPerBin = frameLimit.toDouble() / peaks.size
        var frame = first
        while (frame < limit) {
            val bin = (frame / framesPerBin).toInt().coerceIn(peaks.indices)
            val end = ceil((bin + 1) * framesPerBin).toLong().coerceIn(frame + 1, limit)
            var peak = 0
            repeat(((end - frame) * channels).toInt()) { peak = maxOf(peak, abs(sample(data))) }
            peaks[bin] = maxOf(peaks[bin], peak / 32768f)
            frame = end
        }
    }

    fun finish(): FloatArray {
        // Container durations may overestimate the decoded track. Unvisited bins stay empty.
        if (nextFrame == 0L) throw IOException("No audio frames for song waveform")
        return peaks
    }
}
