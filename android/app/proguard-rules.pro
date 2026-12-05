# kotlinx.serialization: keep the generated serializers of the API models.
-keepattributes *Annotation*, InnerClasses
-keepclassmembers class dev.taskdesk.mobile.api.** { *** Companion; }
-keepclasseswithmembers class dev.taskdesk.mobile.api.** { kotlinx.serialization.KSerializer serializer(...); }
