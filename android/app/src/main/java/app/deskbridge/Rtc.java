package app.deskbridge;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import org.json.JSONObject;
import org.webrtc.*;

/** Shared WebRTC setup. Everything outside file transfer runs on the main thread. */
final class Rtc {
    static final String RELAY = "wss://deskbridge-relay.husnainahmad.workers.dev";
    static final Handler MAIN = new Handler(Looper.getMainLooper());
    static final OkHttpClient HTTP = new OkHttpClient.Builder().pingInterval(30, TimeUnit.SECONDS).connectTimeout(10, TimeUnit.SECONDS).build();
    private static PeerConnectionFactory factory;
    private static EglBase egl;

    static EglBase egl() { if (egl == null) egl = EglBase.create(); return egl; }
    static PeerConnectionFactory factory(Context c) {
        if (factory == null) {
            PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(c.getApplicationContext()).createInitializationOptions());
            factory = PeerConnectionFactory.builder()
                .setAudioDeviceModule(Sound.module(c))
                .setVideoDecoderFactory(new DefaultVideoDecoderFactory(egl().getEglBaseContext()))
                .setVideoEncoderFactory(new DefaultVideoEncoderFactory(egl().getEglBaseContext(), true, false))
                .createPeerConnectionFactory();
        }
        return factory;
    }
    /** Puts H.264 first. Graphics chips encode it, which is many times faster than the processor. */
    static void preferH264(RtpTransceiver t) {
        java.util.List<RtpCapabilities.CodecCapability> all = new java.util.ArrayList<>(factory.getRtpReceiverCapabilities(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO).codecs);
        all.sort(java.util.Comparator.comparing(x -> !"H264".equalsIgnoreCase(x.name)));
        t.setCodecPreferences(all);
    }
    /** Gives sound its own stream. In one stream with the picture, each waits for the other. */
    static String unsync(String sdp) {
        StringBuilder out = new StringBuilder();
        for (String part : sdp.split("(?m)(?=^m=)")) out.append(part.startsWith("m=audio") ? part.replaceAll("(msid:)\\S+", "$1sound") : part);
        return out.toString();
    }
    interface Text { void accept(String s); }

    /** Peer connection with unused callbacks filled in, that hands over its SDP once candidates are gathered. */
    abstract static class Peer implements PeerConnection.Observer, SdpObserver {
        final PeerConnection pc;
        private Text gathered;
        private boolean closed;

        Peer(Context c) {
            PeerConnection.RTCConfiguration cfg = new PeerConnection.RTCConfiguration(
                Collections.singletonList(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()));
            cfg.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN;
            cfg.bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE;
            pc = factory(c).createPeerConnection(cfg, this);
        }
        abstract void failed(String why);

        void describe(boolean offer, Text done) {
            gathered = done;
            if (offer) pc.createOffer(this, new MediaConstraints()); else pc.createAnswer(this, new MediaConstraints());
        }
        private void finishGathering() {
            if (gathered == null || closed || pc.getLocalDescription() == null) return;
            Text g = gathered;
            gathered = null;
            g.accept(pc.getLocalDescription().description);
        }
        void close() { if (closed) return; closed = true; MAIN.post(pc::dispose); }
        boolean isClosed() { return closed; }

        @Override public void onCreateSuccess(SessionDescription d) {
            MAIN.post(() -> { if (!closed) { pc.setLocalDescription(this, d); MAIN.postDelayed(this::finishGathering, 2500); } });
        }
        @Override public void onSetSuccess() {}
        @Override public void onCreateFailure(String e) { MAIN.post(() -> { if (!closed) failed(e); }); }
        @Override public void onSetFailure(String e) { onCreateFailure(e); }
        @Override public void onIceGatheringChange(PeerConnection.IceGatheringState s) {
            if (s == PeerConnection.IceGatheringState.COMPLETE) MAIN.post(this::finishGathering);
        }
        @Override public void onConnectionChange(PeerConnection.PeerConnectionState s) {
            if (s == PeerConnection.PeerConnectionState.FAILED) onCreateFailure("Connection lost");
        }
        @Override public void onSignalingChange(PeerConnection.SignalingState s) {}
        @Override public void onIceConnectionChange(PeerConnection.IceConnectionState s) {}
        @Override public void onIceConnectionReceivingChange(boolean b) {}
        @Override public void onIceCandidate(IceCandidate c) {}
        @Override public void onIceCandidatesRemoved(IceCandidate[] c) {}
        @Override public void onAddStream(MediaStream s) {}
        @Override public void onRemoveStream(MediaStream s) {}
        @Override public void onDataChannel(DataChannel d) {}
        @Override public void onRenegotiationNeeded() {}
    }

    interface OnJson { void accept(JSONObject m); }
    static void listen(DataChannel dc, OnJson message, Runnable open, Runnable closed) {
        dc.registerObserver(new DataChannel.Observer() {
            @Override public void onBufferedAmountChange(long l) {}
            @Override public void onStateChange() {
                DataChannel.State s = dc.state();
                MAIN.post(() -> { if (s == DataChannel.State.OPEN && open != null) open.run(); if (s == DataChannel.State.CLOSED && closed != null) closed.run(); });
            }
            @Override public void onMessage(DataChannel.Buffer b) {
                String text = text(b.data);
                MAIN.post(() -> { try { message.accept(new JSONObject(text)); } catch (org.json.JSONException ignored) {} });
            }
        });
    }
    static String text(ByteBuffer b) {
        byte[] a = new byte[b.remaining()];
        b.get(a);
        return new String(a, StandardCharsets.UTF_8);
    }
    static void send(DataChannel dc, JSONObject m) {
        dc.send(new DataChannel.Buffer(ByteBuffer.wrap(m.toString().getBytes(StandardCharsets.UTF_8)), false));
    }
    /** json("t", "key", "d", true) */
    static JSONObject json(Object... kv) {
        JSONObject o = new JSONObject();
        try { for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); } catch (org.json.JSONException e) { throw new RuntimeException(e); }
        return o;
    }
}
