package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.UsageSummary
import dev.taskdesk.mobile.api.json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The phone's Usage page reads GET /api/usage and says the same as web/Usage.tsx (and the iPhone's UsageReportTests). */
class UsageRulesTest {
    private val s = json.decodeFromString(UsageSummary.serializer(), """
        {"from":0,"to":1,"days":7,"scope":"all","total":{"cost":200,"paid":50,"perUse":10,"subscriptions":40,"calls":1234,"tokens":9},
         "fees":[{"id":"a1","vendor":"claude","label":"Alice","plan":null,"planName":null,"source":null,"monthly":null,"inPeriod":0},
                 {"id":"openai:bob","vendor":"openai","label":"Bob · Codex","plan":"plus","planName":"Plus","source":"api","monthly":20,"inPeriod":4.6}],
         "feesEditable":true,
         "plans":{"claude":{"list":[],"fetched":null,"error":null,"source":"claude.com/pricing"},"openai":{"list":[],"fetched":1,"error":null,"source":"openai.com"},"google":{"list":[],"fetched":null,"error":"no page","source":"one.google.com"}},
         "paid":[],"prices":{"fetched":0,"source":"built-in"},
         "people":[{"id":"alice","label":"Alice","cost":150,"share":0.75,"calls":10}],
         "kinds":[],"categories":[],"models":[],
         "daily":[{"day":"2026-12-01","cost":20,"paid":5,"byPerson":{"alice":20}}],
         "top":[{"id":"t1","title":"Build","person":"alice","category":"coding","cost":80,"calls":40,"kinds":{},"model":"opus","avgContext":120000,"cacheHit":0.9,"why":"Opus"}],
         "stats":{"cacheHit":0.9,"over400k":0.1,"over400kCalls":0.05,"opusShare":0.8,"avgContext":150000,
                  "contexts":[{"label":"<50k","calls":0,"cost":0,"perCall":0},{"label":"50–100k","calls":4,"cost":20,"perCall":5}],
                  "parts":{"input":10,"output":30,"cacheRead":120,"cacheWrite":40},"night":0.2},
         "change":null,"unsorted":0,"classifying":false}
    """)

    @Test fun moneyLikeTheWeb() {
        assertEquals("$1,234", UsageRules.money(1234.4))
        assertEquals("$42", UsageRules.money(42.4))
        assertEquals("$4.50", UsageRules.money(4.5))
        assertEquals("26 %", UsageRules.pct(0.256))
        assertEquals("150k", UsageRules.kTok(150_400.0))
    }

    @Test fun decodesTheServerSummary() {
        assertEquals(50.0, s.total.paid, 0.0)
        assertEquals(2, s.fees.size)
        assertEquals("Build", s.top.first().title)
    }

    @Test fun costPartsAddUpInReaderOrder() {
        val parts = UsageRules.costParts(s)
        assertEquals(listOf("cacheRead", "cacheWrite", "output", "input"), parts.map { it.id })
        assertEquals(200.0, parts.sumOf { it.cost }, 0.0)
        assertEquals(0.6, parts[0].share, 0.0001)
    }

    @Test fun contextRowsSkipEmptySizes() = assertEquals(listOf("50–100k"), UsageRules.contextRows(s).map { it.id })

    @Test fun notesNameBrokenSourcesAndUnknownPlans() {
        assertEquals("actually paid · some plans unknown", UsageRules.paidNote(s))
        val notes = UsageRules.subscriptionNotes(s)
        assertTrue(notes.contains("Pick it in Settings › Usage on the web"))
        assertFalse("a vendor no row uses is not named", notes.contains("one.google.com"))
        assertFalse(notes.contains("a month in total"))
    }

    @Test fun theDemoHasAUsagePage() {
        Demo.reset()
        val d = json.decodeFromString(UsageSummary.serializer(), Demo.handle("/api/usage?days=7", "GET", null))
        assertEquals(7, d.daily.size)
        assertEquals(1, d.fees.size)
        assertEquals("actually paid", UsageRules.paidNote(d))
    }
}
