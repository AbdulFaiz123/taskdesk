# kotlinx.serialization: keep the generated serializers of the API models.
-keepattributes *Annotation*, InnerClasses
-keepclassmembers class dev.taskdesk.mobile.api.** { *** Companion; }
-keepclasseswithmembers class dev.taskdesk.mobile.api.** { kotlinx.serialization.KSerializer serializer(...); }
-keepclassmembers class dev.taskdesk.mobile.vault.** { *** Companion; }
-keepclasseswithmembers class dev.taskdesk.mobile.vault.** { kotlinx.serialization.KSerializer serializer(...); }
-keepclassmembers class dev.taskdesk.mobile.secure.** { *** Companion; }
-keepclasseswithmembers class dev.taskdesk.mobile.secure.** { kotlinx.serialization.KSerializer serializer(...); }
# The 1Password WebView's bridge.
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
