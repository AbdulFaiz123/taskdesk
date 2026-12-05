# Voice transcription: which model, and why

How Taskdesk turns voice messages and dictation into text on a server, and the test behind it (December 2026).

## What runs

| Use | First engine | Backup |
| --- | --- | --- |
| Voice message (sent at once, transcribed afterwards) | Mistral Voxtral Small Transcribe 3.0 through the person's own OpenRouter key (`OPENROUTER_API_KEY` provider key, or `TASKDESK_SECRET_OPENROUTER_KEY` for the whole server) | OpenAI `gpt-transcribe`, started at the same time; used alone when Voxtral fails, takes more than 20 s, or its text is far too short. When both answer, OpenAI `gpt-4.1-mini` merges the two transcripts into one (it waits at most 5 s for the backup) |
| Live dictation (text into the reply box) | OpenAI `gpt-transcribe` (about 1 s); Voxtral when the server has no OpenAI key | `whisper-1` when the text is far too short |
| Mac | whisper.cpp large-v3-turbo on the Mac itself; nothing leaves the machine (never OpenRouter; OpenAI only with `TASKDESK_SECRET_OPENAI_KEY`) | |

Without an OpenRouter key, voice messages use `gpt-transcribe` like dictation. Settings: `TASKDESK_VOICE_STT_MODEL` (an OpenRouter speech model, or `off`), `TASKDESK_STT_MODEL`, `TASKDESK_STT_RETRY_MODEL`, `TASKDESK_VOICE_STT_WAIT_MS`, `TASKDESK_VOICE_MERGE_WAIT_MS`.

**Too-short check** (`looksCut` in `server/dictate.ts`): complete transcripts of real messages have 2.3 or more words per second of loud audio. Transcripts with skipped sentences had 0.3 to 0.9. Below 1.2 words per second (and at least 4 s of speech), the next engine transcribes the recording again, and the longer text wins.

## Why: the lost half

A voice message of 8.7 s came through as one sentence ("Gib mir die Card gleich gern nochmal."). The stored recording has speech for the full 8.7 s, so the recorder and the upload were not the cause. The clean-up step keeps every sentence. The cause was the model: `gpt-4o-transcribe`, the default until then, skipped sentences. On this clip it skipped part of the speech in 5 of 5 runs. Over the stored messages about 1 in 10 had far too little text for their length.

## Second test: 150 messages, judged by listening

150 real voice messages (German, English and mixed). The reference text of each comes from Google Gemini Pro listening to the audio, with the drafts of the first four systems as help (the audio decides). "Merge" is `gpt-4.1-mini` writing one transcript from the drafts. Messages >15 % wrong: messages with at least 5 words and more than 15 % word errors.

| Setup | WER | CER | Mixed WER | Messages >15 % wrong | Extra cost per min |
| --- | --- | --- | --- | --- | --- |
| Merge of Voxtral + gpt-transcribe + AssemblyAI | **5.2** | 3.0 | **5.4** | **7** | + 0.005 |
| **Merge of Voxtral + gpt-transcribe (runs now)** | 5.4 | 2.7 | 5.5 | 10 | about 0 (both run anyway) |
| Voxtral alone | 5.7 | **2.6** | 5.8 | 12 (3 calls failed, not counted) | |
| gpt-transcribe alone | 6.0 | 3.0 | 6.0 | 9 | |
| AssemblyAI Universal-3.6 Pro | 6.6 | 3.7 | 6.7 | 10 | |
| ElevenLabs Scribe v2 | 12.2 | 4.0 | 12.6 | 48 | |

Per message, the merge of two was better than Voxtral alone on 46, worse on 31, equal on 73. The third transcript (AssemblyAI) gained only 0.2 points more for 0.005 USD per minute, so it is not used. The test spent USD 2.71, with a hard cap of USD 5 in the test script.

## First test

27 real voice messages (12.3 min; German, English and German with English words in one sentence), 10 of them picked because their stored transcript looked too short. The reference text of each clip is a word-by-word majority vote over the outputs of 12 models; fillers (um, äh) are not counted. That favors models that agree with the majority, so treat differences under about 1 point as noise.

- WER: word error rate. CER: character error rate with spaces and punctuation removed, so "Help Center" and "Helpcenter" count the same.
- Mixed WER: only the messages that mix German and English.
- Terms: English words inside German sentences (Card, Session, Help Center, Presets, …) and product names, found / in the reference.
- Cut: clips with less than 80 % of the reference's words.

| Model | WER | CER | Mixed WER | Terms | Cut | Latency median (p90) | USD / min |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Mistral Voxtral Small Transcribe 3.0 (OpenRouter) | **2.9** | **1.4** | **3.7** | 29/31 | 0 | 3.7 s (12 s) | 0.0040 |
| OpenAI gpt-transcribe | 4.5 | 2.7 | 5.8 | **31/31** | 1 | 1.2 s (1.7 s) | 0.0045 |
| OpenAI gpt-4o-mini-transcribe (2025-12-15) | 6.8 | 4.0 | 7.2 | 30/31 | 1 | 1.0 s | 0.0030 |
| AssemblyAI Universal-3.6 Pro | 6.3 | 4.1 | 8.7 | 26/31 | 1 | 0.5 s | 0.0050 |
| Microsoft MAI-Transcribe 2.5 | 9.8 | 3.6 | 8.5 | 30/31 | 0 | 0.8 s | |
| ElevenLabs Scribe v2 | 11.4 | 3.9 | 12.4 | 30/31 | 0 | 1.2 s | 0.0037 |
| Google Gemini 3.5 Transcribe | 9.3 | 4.1 | 10.5 | 28/31 | 1 | 2.7 s | |
| Deepgram Nova-3 multilingual (keyterms) | 11.3 | 5.4 | 13.1 | 28/31 | 0 | 0.5 s | 0.0065 |
| Whisper large-v3 | 10.4 | 7.8 | 8.3 | 28/31 | 1 | 1.1 s | 0.0005 |
| Google Chirp 3 | 19.4 | 15.8 | 33.6 | 24/31 | 2 | 6.1 s | 0.0160 |
| **OpenAI gpt-4o-transcribe (old default)** | 20.5 | 18.1 | 21.0 | 23/31 | **8** | 1.5 s | 0.0060 |

Notes:
- Voxtral was better than gpt-transcribe on 14 clips, worse on 4, equal on 9. It is slow now and then: of 81 calls, 7 took more than 20 s and 1 failed after 180 s. That is why gpt-transcribe runs next to it as a backup for voice messages, and why live dictation stays on gpt-transcribe.
- Scribe v2 writes fillers and false starts ("should that-- or"), which counts against it in WER; its CER is close to the top group.
- A vocabulary prompt made no measurable difference for Voxtral (3.0 vs 2.9 WER) or gpt-transcribe (4.5 both).
- Not tested: Speechmatics and Soniox (no account; not on OpenRouter).
- The test spent about USD 0.91, with a hard cap of USD 5 in the test script.
