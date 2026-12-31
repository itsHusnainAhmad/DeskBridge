package app.deskbridge;

import android.media.*;
import android.media.projection.MediaProjection;
import android.os.Build;
import java.nio.ByteBuffer;
import org.webrtc.audio.JavaAudioDeviceModule;

/** Sends what this phone is playing. The microphone is never opened. */
final class Sound implements JavaAudioDeviceModule.AudioBufferCallback {
    static final Sound SHARED = new Sound();
    static final int RATE = 48000;
    private volatile AudioRecord playing;

    static JavaAudioDeviceModule module(android.content.Context c) {
        JavaAudioDeviceModule m = JavaAudioDeviceModule.builder(c.getApplicationContext()).setAudioBufferCallback(SHARED)
            .setInputSampleRate(RATE).setOutputSampleRate(RATE).setUseStereoInput(true).setUseStereoOutput(true).setUseHardwareAcousticEchoCanceler(false).setUseHardwareNoiseSuppressor(false)
            // Play the other side as media, not as a phone call, so the volume keys and speaker behave normally.
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .createAudioDeviceModule();
        m.setAudioRecordEnabled(false);
        return m;
    }
    boolean start(MediaProjection p) {
        if (Build.VERSION.SDK_INT < 29 || p == null) return false;
        try {
            AudioPlaybackCaptureConfiguration what = new AudioPlaybackCaptureConfiguration.Builder(p)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA).addMatchingUsage(AudioAttributes.USAGE_GAME).addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                .excludeUid(android.os.Process.myUid()).build(); // not our own sound, which would echo
            AudioRecord r = new AudioRecord.Builder().setAudioPlaybackCaptureConfig(what)
                .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_IN_STEREO).build())
                .setBufferSizeInBytes(RATE * 4 / 10).build();
            r.startRecording();
            playing = r;
            return true;
        } catch (RuntimeException e) { return false; } // no permission, or this phone does not allow it
    }
    void stop() {
        AudioRecord r = playing;
        playing = null;
        if (r == null) return;
        try { r.stop(); } catch (IllegalStateException ignored) {}
        Rtc.MAIN.postDelayed(r::release, 300); // the audio thread may still be finishing a read
    }
    /** Called for every 10 ms. Reading waits for the sound, which also keeps the time. */
    @Override public long onBuffer(ByteBuffer b, int format, int channels, int rate, int bytes, long time) {
        AudioRecord r = playing;
        int n = r == null || channels != 2 || rate != RATE ? -1 : r.read(b, b.capacity());
        if (n < b.capacity()) {
            for (int i = Math.max(0, n); i < b.capacity(); i++) b.put(i, (byte) 0);
            if (n <= 0) try { Thread.sleep(10); } catch (InterruptedException ignored) {}
        }
        return time;
    }
}
