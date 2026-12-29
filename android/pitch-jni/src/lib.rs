use jni::objects::{JFloatArray, JObject, JShortArray};
use jni::sys::{jboolean, jint, jlong, JNI_FALSE};
use jni::JNIEnv;
use ktone_core::pitch::{PitchTracker, TrackerConfig};

const FRAME: usize = 2048;
const HOP: usize = 512;

struct Detector {
    tracker: PitchTracker,
    pcm: [i16; FRAME],
    normalized: [f32; FRAME],
}

impl Detector {
    fn new(sample_rate: i32) -> Self {
        let rate = sample_rate as f32;
        Self {
            tracker: PitchTracker::new(rate, FRAME, TrackerConfig::for_hop(rate, HOP)),
            pcm: [0; FRAME],
            normalized: [0.0; FRAME],
        }
    }

    fn analyze(&mut self) -> Option<[f32; 5]> {
        for (dest, &sample) in self.normalized.iter_mut().zip(&self.pcm) {
            *dest = f32::from(sample) / 32768.0;
        }
        self.tracker.process(&self.normalized, 440.0).map(|pitch| {
            [
                pitch.frequency_hz,
                pitch.midi,
                pitch.stable_midi as f32,
                pitch.center_cents,
                if pitch.center_ready { 1.0 } else { 0.0 },
            ]
        })
    }
}

#[no_mangle]
extern "system" fn Java_dev_severnbli_ktone_nativeapp_RustPitch_nativeCreate(
    _env: JNIEnv,
    _this: JObject,
    sample_rate: jint,
) -> jlong {
    if sample_rate <= 0 {
        return 0;
    }
    Box::into_raw(Box::new(Detector::new(sample_rate))) as jlong
}

#[no_mangle]
extern "system" fn Java_dev_severnbli_ktone_nativeapp_RustPitch_nativeProcess(
    env: JNIEnv,
    _this: JObject,
    handle: jlong,
    frame: JShortArray,
    output: JFloatArray,
) -> jboolean {
    // The Kotlin owner grants a single caller this handle until nativeProcess returns.
    let Some(detector) = (unsafe { (handle as *mut Detector).as_mut() }) else {
        return JNI_FALSE;
    };
    if env
        .get_short_array_region(&frame, 0, &mut detector.pcm)
        .is_err()
    {
        return JNI_FALSE;
    }
    let Some(pitch) = detector.analyze() else {
        return JNI_FALSE;
    };
    env.set_float_array_region(&output, 0, &pitch)
        .is_ok()
        .into()
}

#[no_mangle]
extern "system" fn Java_dev_severnbli_ktone_nativeapp_RustPitch_nativeDestroy(
    _env: JNIEnv,
    _this: JObject,
    handle: jlong,
) {
    if handle != 0 {
        // RustPitch releases each nativeCreate allocation exactly once, outside processing.
        drop(unsafe { Box::from_raw(handle as *mut Detector) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_is_unpitched() {
        assert!(Detector::new(48_000).analyze().is_none());
    }

    #[test]
    fn overlapping_pcm_frames_track_the_note_before_the_center_is_ready() {
        for rate in [44_100, 48_000] {
            let mut detector = Detector::new(rate);
            let frequency = 440.0 * 2.0_f32.powf(25.0 / 1200.0);
            let mut first = None;
            let mut last = None;
            for hop in 0..40 {
                for (i, sample) in detector.pcm.iter_mut().enumerate() {
                    let time = (hop * HOP + i) as f32 / rate as f32;
                    *sample = (15_000.0 * (std::f32::consts::TAU * frequency * time).sin()) as i16;
                }
                last = detector.analyze();
                if first.is_none() {
                    first = last;
                }
            }
            let onset = first.expect("voiced onset");
            assert!((onset[0] - frequency).abs() < 1.0);
            assert_eq!(onset[2], 69.0);
            assert_eq!(onset[4], 0.0, "onset must not be judged");
            let settled = last.expect("pitched tone");
            let [hz, midi, stable, center, ready] = settled;
            assert_eq!(ready, 1.0, "steady note can be judged");
            assert!((hz - frequency).abs() < 0.6);
            assert!((midi - 69.25).abs() < 0.03);
            assert_eq!(stable, 69.0);
            assert!((center - 25.0).abs() < 3.0);
        }
    }
}
