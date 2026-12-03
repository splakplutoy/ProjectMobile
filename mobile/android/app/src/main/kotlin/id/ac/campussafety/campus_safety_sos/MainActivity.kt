package id.ac.campussafety.campus_safety_sos

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "campus_safety/device")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "stateDirectory" -> {
                        val name = "campus-safety-demo.json"
                        val previous = File(filesDir, name)
                        val current = File(noBackupFilesDir, name)
                        if (previous.exists() && !current.exists() && !previous.renameTo(current)) {
                            result.error("migration_failed", "Penyimpanan SOS belum bisa dipindahkan.", null)
                        } else {
                            File(filesDir, "$name.tmp").delete()
                            result.success(noBackupFilesDir.absolutePath)
                        }
                    }
                    "openMap" -> {
                        val latitude = call.argument<Number>("latitude")?.toDouble()
                        val longitude = call.argument<Number>("longitude")?.toDouble()
                        if (latitude == null || longitude == null ||
                            latitude !in -90.0..90.0 || longitude !in -180.0..180.0) {
                            result.error("invalid_location", "Koordinat tidak valid.", null)
                        } else {
                            val url = Uri.parse("https://www.google.com/maps/search").buildUpon()
                                .appendQueryParameter("api", "1")
                                .appendQueryParameter("query", "$latitude,$longitude")
                                .build()
                            try {
                                startActivity(Intent(Intent.ACTION_VIEW, url))
                                result.success(null)
                            } catch (_: ActivityNotFoundException) {
                                result.error("no_map_app", "Peta belum tersedia.", null)
                            }
                        }
                    }
                    else -> result.notImplemented()
                }
            }
    }
}
