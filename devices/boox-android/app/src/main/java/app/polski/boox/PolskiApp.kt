package app.polski.boox

import android.app.Application
import android.os.Build
import android.util.Log
import com.onyx.android.sdk.base.utils.ResManager
import com.onyx.android.sdk.rx.RxManager
import org.lsposed.hiddenapibypass.HiddenApiBypass

/** On a Boox, prepares the Onyx SDK the way Notable and Onyx's pen demo do. */
class PolskiApp : Application() {
    override fun onCreate() {
        super.onCreate()
        if (!Eink.isOnyx) return
        try {
            RxManager.Builder.initAppContext(this)
            ResManager.init(this)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HiddenApiBypass.setHiddenApiExemptions("")
            }
        } catch (t: Throwable) {
            Log.w("PolskiApp", "Onyx SDK setup failed: ${t.message}")
        }
    }
}
