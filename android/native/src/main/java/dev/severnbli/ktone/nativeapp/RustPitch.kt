package dev.severnbli.ktone.nativeapp

import java.util.concurrent.atomic.AtomicInteger

/** Stateful detector for overlapping mono PCM16 frames. Create one per capture session. */
class RustPitch(sampleRate: Int) : AutoCloseable {
    private val state = AtomicInteger(IDLE)
    private val handle: Long

    init {
        require(sampleRate > 0) { "Sample rate must be positive" }
        handle = nativeCreate(sampleRate)
        check(handle != 0L) { "Could not initialize the pitch tracker" }
    }

    /** On success, writes Hz, fractional MIDI, stable MIDI, centered cents and center readiness (0 or 1). */
    fun process(frame: ShortArray, output: FloatArray): Boolean {
        require(frame.size == FRAME_SIZE && output.size >= OUTPUT_SIZE)
        check(state.compareAndSet(IDLE, PROCESSING)) { "Pitch tracker busy or closed" }
        return try {
            nativeProcess(handle, frame, output)
        } finally {
            // A simultaneous close leaves disposal to the in-flight call.
            if (!state.compareAndSet(PROCESSING, IDLE)) nativeDestroy(handle)
        }
    }

    override fun close() {
        if (state.getAndSet(CLOSED) == IDLE) nativeDestroy(handle)
    }

    private external fun nativeCreate(sampleRate: Int): Long
    private external fun nativeProcess(handle: Long, frame: ShortArray, output: FloatArray): Boolean
    private external fun nativeDestroy(handle: Long)

    companion object {
        const val FRAME_SIZE = 2048
        const val HOP_SIZE = 512
        const val OUTPUT_SIZE = 5
        private const val IDLE = 0
        private const val PROCESSING = 1
        private const val CLOSED = 2

        init {
            System.loadLibrary("ktone_pitch")
        }
    }
}
