# Reading Log

Webapp per registrare le sessioni di lettura nel vault Obsidian
(`logs/reading-log.md`), al posto dello shortcut iOS.

- Libri in corso: Literal (currently reading) + Reader (tag `shortlist`).
- Long-form e newsletter: Readwise Reader.
- Musica: playlist Spotify.
- Scrittura nel vault: link Advanced URI (`obsidian://adv-uri?...&mode=append`).

Pagina su GitHub Pages (cartella `docs/`). Le API (Literal, Reader, Spotify, notifiche) stanno in un Worker Cloudflare (`worker/`), protetto da una chiave personale.
