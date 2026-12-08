# Voice transcription: which model

How Taskdesk turns voice messages and dictation into text on a server.

Maintainers: how these models were picked and tested is in [maintainers/voice-transcription.md](maintainers/voice-transcription.md).

## What runs

| Use | First engine | Backup |
| --- | --- | --- |
| Voice message (sent at once, transcribed afterwards) | Mistral Voxtral Small Transcribe 3.0 through the person's own OpenRouter key (`OPENROUTER_API_KEY` provider key, or `TASKDESK_SECRET_OPENROUTER_KEY` for the whole server) | OpenAI `gpt-transcribe`, started at the same time; used alone when Voxtral fails, takes more than 20 s, or its text is far too short. When both answer, OpenAI `gpt-4.1-mini` merges the two transcripts into one (it waits at most 5 s for the backup) |
| Live dictation (text into the reply box) | OpenAI `gpt-transcribe` (about 1 s); Voxtral when the server has no OpenAI key | `whisper-1` when the text is far too short |
| Mac | whisper.cpp large-v3-turbo on the Mac itself; nothing leaves the machine (never OpenRouter; OpenAI only with `TASKDESK_SECRET_OPENAI_KEY`) | |

Without an OpenRouter key, voice messages use `gpt-transcribe` like dictation. Settings: `TASKDESK_VOICE_STT_MODEL` (an OpenRouter speech model, or `off`), `TASKDESK_STT_MODEL`, `TASKDESK_STT_RETRY_MODEL`, `TASKDESK_VOICE_STT_WAIT_MS`, `TASKDESK_VOICE_MERGE_WAIT_MS`.

**Too-short check** (`looksCut` in `server/dictate.ts`): complete transcripts have 2.3 or more words per second of loud audio. Transcripts with skipped sentences had 0.3 to 0.9. Below 1.2 words per second (and at least 4 s of speech), the next engine transcribes the recording again, and the longer text wins.
