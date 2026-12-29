package dev.severnbli.ktone.nativeapp

import android.net.Uri
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.EOFException
import java.io.FileOutputStream
import java.io.IOException
import java.io.UTFDataFormatException
import java.nio.ByteBuffer
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.UUID

data class HistoryReference(
    val song: SongInfo?,
    val startMs: Long,
    val endMs: Long,
    val semitones: Int,
    val originalClip: SongClip?,
    val originalPoints: List<PitchPoint>,
)

data class HistoryTakeInfo(val id: String, val recordedAtMs: Long)
data class HistoryGroup(
    val id: String,
    val songName: String?,
    val startMs: Long,
    val endMs: Long,
    val semitones: Int,
    val takes: List<HistoryTakeInfo>,
)
data class HistoryPerformance(val audio: SongClip, val points: List<PitchPoint>)

/**
 * Private, single-process archive. Call on a worker. Final names become visible only after a
 * complete write. One group shares its original reference across all dates and recordings.
 */
internal class HistoryStore(private val directory: File) {
    private var prepared = false

    private fun prepare() {
        if (prepared) return
        Files.createDirectories(directory.toPath())
        // A process may have stopped after staging a save or unlinking a deleted group.
        directory.children().filter { it.name.startsWith(".pending-") }.forEach { it.deleteRecursively() }
        prepared = true
    }

    fun groups(): List<HistoryGroup> = synchronized(lock) {
        prepare()
        directory.children().filter { it.isDirectory && groupIdFormat.matches(it.name) }.mapNotNull { group ->
            val takes = takeList(group)
            if (takes.isEmpty()) return@mapNotNull null
            try {
                val header = checkedReference(group)
                HistoryGroup(group.name, header.name, header.startMs, header.endMs, header.semitones, takes)
            } catch (_: InvalidRecord) {
                null
            } catch (_: EOFException) {
                null
            } catch (_: UTFDataFormatException) {
                null
            } catch (_: NoSuchFileException) {
                null
            }
        }.sortedWith(compareByDescending<HistoryGroup> { it.takes.first().recordedAtMs }.thenBy { it.id })
    }

    fun save(reference: HistoryReference, take: HistoryTakeInfo, performance: HistoryPerformance): String = synchronized(lock) {
        prepare()
        require(validTakeId(take.id) && take.recordedAtMs >= 0)
        require((reference.originalClip == null) == (reference.song == null))
        validateBounds(reference.song?.uri?.toString(), reference.song?.durationMs ?: PhraseExercise.DURATION_MS,
            reference.startMs, reference.endMs, reference.semitones)
        val id = groupId(reference)
        val group = directory.resolve(id)
        val newGroup = !group.exists()
        if (!newGroup) {
            val header = checkedReference(group)
            if (header.uri != reference.song?.uri?.toString() || header.startMs != reference.startMs ||
                header.endMs != reference.endMs || header.semitones != reference.semitones) {
                throw InvalidRecord("Saved group does not match the practice reference")
            }
            if (takeList(group).any { it.id == take.id }) return@synchronized id
        }

        val stage = directory.resolve(".pending-${UUID.randomUUID()}")
        val name = "${take.recordedAtMs}.${take.id}.take"
        try {
            val takeFile = if (newGroup) {
                Files.createDirectory(stage.toPath())
                write(stage.resolve("reference")) {
                    writeInt(REFERENCE_V2)
                    writeBoolean(reference.song != null)
                    reference.song?.let { song ->
                        writeUTF(song.uri.toString())
                        writeUTF(song.name)
                        writeLong(song.durationMs)
                    }
                    writeLong(reference.startMs)
                    writeLong(reference.endMs)
                    writeInt(reference.semitones)
                    reference.originalClip?.let { writePerformance(HistoryPerformance(it, reference.originalPoints), reference.endMs - reference.startMs) }
                }
                stage.resolve(name)
            } else stage
            write(takeFile) {
                writeInt(TAKE_V2)
                writePerformance(performance, reference.endMs - reference.startMs)
            }
            val destination = if (newGroup) group else group.resolve(name)
            Files.move(stage.toPath(), destination.toPath(), StandardCopyOption.ATOMIC_MOVE)
        } finally {
            if (stage.exists()) stage.deleteRecursively()
        }
        id
    }

    fun reference(groupId: String): HistoryReference = synchronized(lock) {
        prepare()
        read(groupDir(groupId).resolve("reference")) {
            val h = readHeader()
            val song = h.uri?.let { SongInfo(Uri.parse(it), requireNotNull(h.name), h.durationMs) }
            val original = if (song != null) readPerformance(h.version, keep = true, h.endMs - h.startMs) else null
            checkEnd()
            HistoryReference(song, h.startMs, h.endMs, h.semitones, original?.audio, original?.points.orEmpty())
        }
    }

    fun performance(groupId: String, takeId: String): HistoryPerformance = synchronized(lock) {
        prepare()
        require(validTakeId(takeId))
        val group = groupDir(groupId)
        val take = takeList(group).firstOrNull { it.id == takeId } ?: throw IOException("Missing saved take")
        val header = read(group.resolve("reference")) { readHeader() }
        read(group.resolve("${take.recordedAtMs}.$takeId.take")) {
            val version = when (readInt()) {
                TAKE_V1 -> 1
                TAKE_V2 -> 2
                else -> throw InvalidRecord("Unknown take format")
            }
            val result = requireNotNull(readPerformance(version, keep = true, header.endMs - header.startMs))
            checkEnd()
            result
        }
    }

    fun delete(groupId: String, takeId: String) = synchronized(lock) {
        prepare()
        require(validTakeId(takeId))
        val group = groupDir(groupId)
        if (!group.exists()) return@synchronized
        val takes = takeList(group)
        val take = takes.firstOrNull { it.id == takeId } ?: return@synchronized
        if (takes.size == 1) {
            val trash = directory.resolve(".pending-${UUID.randomUUID()}")
            Files.move(group.toPath(), trash.toPath(), StandardCopyOption.ATOMIC_MOVE)
            trash.deleteRecursively()
        } else {
            Files.delete(group.resolve("${take.recordedAtMs}.$takeId.take").toPath())
        }
        Unit
    }

    private fun checkedReference(group: File): Header = read(group.resolve("reference")) {
        val header = readHeader()
        if (header.uri != null) readPerformance(header.version, keep = false, header.endMs - header.startMs)
        checkEnd()
        header
    }

    private fun groupDir(id: String): File {
        require(groupIdFormat.matches(id))
        return directory.resolve(id)
    }

    private fun takeList(group: File): List<HistoryTakeInfo> = group.children().mapNotNull { file ->
        if (!file.isFile || !file.name.endsWith(".take")) return@mapNotNull null
        val (date, id) = file.name.removeSuffix(".take").split('.', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
        val timestamp = date.toLongOrNull()?.takeIf { it >= 0 && it.toString() == date } ?: return@mapNotNull null
        if (validTakeId(id)) HistoryTakeInfo(id, timestamp) else null
    }.sortedWith(compareByDescending<HistoryTakeInfo> { it.recordedAtMs }.thenBy { it.id })

    private class InvalidRecord(message: String) : IOException(message)

    private companion object {
        val lock = Any()
        val groupIdFormat = Regex("[0-9a-f]{64}")
        val takeIdFormat = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        const val REFERENCE_V1 = 0x4b485201
        const val TAKE_V1 = 0x4b485401
        const val REFERENCE_V2 = 0x4b485202
        const val TAKE_V2 = 0x4b485402
        fun validTakeId(id: String) = takeIdFormat.matches(id)
        fun File.children() = listFiles() ?: throw IOException("Cannot list history directory")

        // The URI distinguishes different songs with the same display name. The original samples
        // distinguish a file replaced in place. The version identifies the built-in exercise.
        fun groupId(reference: HistoryReference): String {
            val digest = MessageDigest.getInstance("SHA-256")
            val header = ByteArrayOutputStream()
            DataOutputStream(header).use {
                it.writeInt(REFERENCE_V1)
                it.writeUTF(reference.song?.uri?.toString() ?: "")
                it.writeLong(reference.startMs)
                it.writeLong(reference.endMs)
                it.writeInt(reference.semitones)
                it.writeInt(reference.originalClip?.sampleRate ?: 0)
            }
            digest.update(header.toByteArray())
            reference.originalClip?.let { clip -> pcmBlocks(clip.samples) { data, count -> digest.update(data, 0, count) } }
            return digest.digest().joinToString("") { "%02x".format(it) }
        }

        fun pcmBlocks(samples: ShortArray, block: (ByteArray, Int) -> Unit) {
            val bytes = ByteArray(8192)
            val shorts = ByteBuffer.wrap(bytes).asShortBuffer()
            var offset = 0
            while (offset < samples.size) {
                val count = minOf(shorts.capacity(), samples.size - offset)
                shorts.clear()
                shorts.put(samples, offset, count)
                block(bytes, count * 2)
                offset += count
            }
        }

        fun write(file: File, block: DataOutputStream.() -> Unit) {
            FileOutputStream(file).use { stream ->
                val data = DataOutputStream(stream.buffered())
                data.block()
                data.flush()
                stream.fd.sync()
            }
        }

        fun <T> read(file: File, block: DataInputStream.() -> T): T =
            DataInputStream(Files.newInputStream(file.toPath()).buffered()).use(block)

        fun DataOutputStream.writePerformance(performance: HistoryPerformance, durationMs: Long) {
            val audio = performance.audio
            validateSamples(audio.sampleRate, audio.samples.size, durationMs)
            require(performance.points.size <= 3000)
            writeInt(audio.sampleRate)
            writeInt(audio.samples.size)
            pcmBlocks(audio.samples) { data, count -> write(data, 0, count) }
            writeInt(performance.points.size)
            var previous = 0f
            for (point in performance.points) {
                validatePoint(point.seconds, point.midi, point.centerMidi, previous, durationMs)
                writeFloat(point.seconds)
                writeFloat(point.midi ?: Float.NaN)
                writeFloat(point.centerMidi ?: Float.NaN)
                previous = point.seconds
            }
        }

        fun validateSamples(rate: Int, count: Int, durationMs: Long) {
            if (rate !in 8000..48000 || count <= 0 || count.toLong() != (durationMs * rate + 500) / 1000) {
                throw InvalidRecord("Invalid saved audio length")
            }
        }

        fun validatePoint(seconds: Float, midi: Float?, center: Float?, previous: Float, durationMs: Long) {
            if (seconds !in previous..durationMs / 1000f ||
                midi != null && midi !in 0f..127f ||
                center != null && (midi == null || center !in 0f..127f)) {
                throw InvalidRecord("Invalid saved pitch point")
            }
        }

        // The list path skips the PCM and checks the contour without retaining sample or point arrays.
        fun DataInputStream.readPerformance(version: Int, keep: Boolean, durationMs: Long): HistoryPerformance? {
            val rate = readInt()
            val count = readInt()
            validateSamples(rate, count, durationMs)
            val samples = if (keep) ShortArray(count) else null
            if (samples == null) {
                if (skipBytes(count * 2) != count * 2) throw EOFException()
            } else {
                val bytes = ByteArray(8192)
                val shorts = ByteBuffer.wrap(bytes).asShortBuffer()
                var offset = 0
                while (offset < count) {
                    val length = minOf(shorts.capacity(), count - offset)
                    readFully(bytes, 0, length * 2)
                    shorts.clear()
                    shorts.get(samples, offset, length)
                    offset += length
                }
            }
            val pointCount = readInt()
            if (pointCount !in 0..3000) throw InvalidRecord("Invalid saved pitch length")
            val points = if (keep) ArrayList<PitchPoint>(pointCount) else null
            var previous = 0f
            repeat(pointCount) {
                val seconds = readFloat()
                val midi = readFloat().takeUnless { it.isNaN() }
                val center = if (version == 1) null else readFloat().takeUnless { it.isNaN() }
                validatePoint(seconds, midi, center, previous, durationMs)
                points?.add(PitchPoint(seconds, midi, center))
                previous = seconds
            }
            return if (samples != null) HistoryPerformance(SongClip(samples, rate), requireNotNull(points)) else null
        }

        data class Header(
            val version: Int,
            val uri: String?,
            val name: String?,
            val durationMs: Long,
            val startMs: Long,
            val endMs: Long,
            val semitones: Int,
        )

        fun validateBounds(uri: String?, durationMs: Long, startMs: Long, endMs: Long, semitones: Int) {
            if (durationMs !in 1..Long.MAX_VALUE / 1000 || startMs < 0 || endMs <= startMs || endMs > durationMs ||
                endMs - startMs !in minOf(PhraseExercise.MIN_SEGMENT_MS, durationMs)..PhraseExercise.MAX_SEGMENT_MS ||
                semitones !in -PhraseExercise.MAX_TRANSPOSE..PhraseExercise.MAX_TRANSPOSE) {
                throw InvalidRecord("Invalid saved fragment bounds or key")
            }
            if (uri == null && (startMs != 0L || endMs != PhraseExercise.DURATION_MS)) {
                throw InvalidRecord("Invalid built-in exercise")
            }
            if (uri != null && !(uri.startsWith("content:") || uri.startsWith("file:"))) {
                throw InvalidRecord("Invalid saved audio source")
            }
        }

        fun DataInputStream.checkEnd() {
            if (read() != -1) throw InvalidRecord("Unexpected data after saved record")
        }

        fun DataInputStream.readHeader(): Header {
            val version = when (readInt()) {
                REFERENCE_V1 -> 1
                REFERENCE_V2 -> 2
                else -> throw InvalidRecord("Unknown practice reference format")
            }
            val imported = when (readUnsignedByte()) {
                0 -> false
                1 -> true
                else -> throw InvalidRecord("Unknown practice reference source")
            }
            val uri = if (imported) readUTF() else null
            val name = if (imported) readUTF() else null
            val durationMs = if (imported) readLong() else PhraseExercise.DURATION_MS
            val header = Header(version, uri, name, durationMs, readLong(), readLong(), readInt())
            validateBounds(uri, durationMs, header.startMs, header.endMs, header.semitones)
            return header
        }
    }
}
