package dev.taskdesk.mobile.api

import dev.taskdesk.mobile.ViewTask
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Unknown fields are ignored: a newer server adds fields without breaking the app (as on the iPhone). */
val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

/** The parts of a task the phone needs (server/store.ts `Task`, ios `TaskItem`). */
@Serializable
data class TaskItem(
    val id: String,
    val title: String = "",
    val cwd: String = "",
    override val status: String = "input",
    override val busy: Boolean = false,
    override val pending: String? = null,
    override val asking: Boolean? = null,
    override val remindAt: Double? = null,
    val updatedAt: Double = 0.0,
    val viewAt: Double? = null,
    val archivedAt: Double? = null,
    val workflow: Workflow? = null,
    val bot: BotRef? = null,
    val preview: String? = null,
    val incognito: Boolean? = null,
    val now: NowLine? = null,
) : ViewTask {
    @Serializable data class Workflow(val jobs: List<Job> = emptyList()) {
        @Serializable data class Job(val cron: String = "", val id: String? = null)
    }
    @Serializable data class BotRef(val name: String? = null)
    @Serializable data class NowLine(val text: String = "", val step: Int? = null, val of: Int? = null)

    override val hasWorkflow: Boolean get() = !workflow?.jobs.isNullOrEmpty()
    override val isBot: Boolean get() = bot != null
    /** The lists sort by it, newest on top: a task keeps its place while it stays in a list. */
    val listTime: Double get() = viewAt ?: updatedAt
    val archivedTime: Double get() = archivedAt ?: updatedAt
    val folderName: String get() = if (incognito == true) "Incognito" else cwd.trimEnd('/').substringAfterLast('/')

    val pendingLabel: String?
        get() = when (pending) {
            "ask" -> "Question"; "done" -> "Done"; "reply" -> "Reply"; "stopped" -> "Stopped"
            "error" -> "Error"; "limit" -> "Usage limit"; else -> null
        }
}

@Serializable data class Option(val label: String = "", val description: String? = null)
@Serializable data class NextStep(val label: String = "", val description: String? = null)
@Serializable data class Ref(val id: String = "", val title: String = "")

/** One row of a task's chat (server/store.ts `ChatEvent`; tools come slim from the phone listener). */
@Serializable
data class ChatEvent(
    val id: String,
    val at: Double = 0.0,
    val kind: String = "",
    val text: String? = null,
    val name: String? = null,
    val summary: String? = null,
    val isError: Boolean? = null,
    val question: String? = null,
    val context: String? = null,
    val options: List<Option>? = null,
    val answered: Boolean? = null,
    val closed: String? = null,
    val nextSteps: List<NextStep>? = null,
    val action: String? = null,
    val label: String? = null,
    val command: String? = null,
    val exitCode: Int? = null,
    val queued: Boolean? = null,
    val act: String? = null,
    val ref: Ref? = null,
    val who: String? = null,
    val dir: String? = null,
)

/** Who the phone acts as (GET /api/me). */
@Serializable data class Me(val person: String? = null, val name: String? = null, val multiplayer: Boolean = false)
