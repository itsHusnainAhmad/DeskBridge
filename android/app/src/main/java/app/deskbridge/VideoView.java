package app.deskbridge;

import android.content.Context;
import android.graphics.SurfaceTexture;
import android.view.TextureView;
import java.util.concurrent.CountDownLatch;
import org.webrtc.*;

/** Draws the remote screen at its own resolution, so zooming in stays sharp. */
final class VideoView extends TextureView implements TextureView.SurfaceTextureListener, VideoSink {
    interface Size { void changed(int w, int h); }
    private final EglRenderer renderer = new EglRenderer("remote");
    private final Size size;
    private volatile int w, h;

    VideoView(Context c, Size size) {
        super(c);
        this.size = size;
        renderer.init(Rtc.egl().getEglBaseContext(), EglBase.CONFIG_PLAIN, new GlRectDrawer());
        setSurfaceTextureListener(this);
    }
    @Override public void onFrame(VideoFrame f) {
        int fw = f.getRotatedWidth(), fh = f.getRotatedHeight();
        if (fw != w || fh != h) {
            w = fw; h = fh;
            post(() -> { buffer(getSurfaceTexture()); renderer.setLayoutAspectRatio((float) fw / fh); size.changed(fw, fh); });
        }
        renderer.onFrame(f);
    }
    private void buffer(SurfaceTexture t) { if (t != null && w > 0) t.setDefaultBufferSize(w, h); }
    @Override public void onSurfaceTextureAvailable(SurfaceTexture t, int a, int b) { buffer(t); renderer.createEglSurface(t); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int a, int b) { buffer(t); }
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t) {
        CountDownLatch done = new CountDownLatch(1);
        renderer.releaseEglSurface(done::countDown);
        ThreadUtils.awaitUninterruptibly(done);
        return true;
    }
    @Override public void onSurfaceTextureUpdated(SurfaceTexture t) {}
    void release() { renderer.release(); }
}
