# Hetzner Cloud Taskdesk

Diese App enthält einen fertigen [Taskdesk](https://taskdesk.dev/)-Server: eine Open-Source-App für Coding-Agenten
(Claude Code und andere), die im Hintergrund rund um die Uhr weiterarbeiten, auch wenn dein Laptop schläft. Du
antwortest ihnen aus der Taskdesk-Desktop-App (Windows, Linux, macOS) oder der Handy-App.

Du kannst sie über die [Hetzner Cloud Console](https://console.hetzner.cloud) oder die
[Hetzner Cloud API](https://docs.hetzner.cloud/#servers-create-a-server) installieren.

## Was installiert ist

- Taskdesk (`/srv/taskdesk/app`, aktualisiert sich alle paar Minuten selbst aus seinen Releases); die Agenten jeder
  Person laufen als eigener Linux-Benutzer.
- Node.js, Claude Code, Google Chrome (der Server-Browser), Docker, der Tailscale-Client (nicht angemeldet).
- Sonst nichts: Im Image sind weder Netzwerk noch Person, Schlüssel oder Anmeldung eingerichtet.

## Erste Schritte

Erstelle deinen Server in der Cloud Console, wähle die App **Taskdesk**, einen Typ mit mindestens 2 vCPU und 4 GB RAM
(empfohlen 4 vCPU und 8 GB) und füge deinen SSH-Key hinzu.

1. Melde dich per SSH als `root` an. Der erste Login schließt die Einrichtung ab (etwa eine Minute): Taskdesk baut ein
   eigenes privates Netzwerk für deine Geräte auf (ohne Tailscale- oder anderes Konto) und zeigt einen **Beitrittscode**
   mit QR-Code.
2. Installiere die Taskdesk-Desktop-App (<https://github.com/taskdeskdev/taskdesk/releases/tag/desktop>) oder die
   Handy-App, füge den Code ein oder scanne ihn, und du bist als Admin des Servers drin. Die Willkommenstour verbindet
   dein Modell-Konto (Claude, Codex, OpenRouter, ...).
3. Einen neuen Code gibt es jederzeit mit `sudo taskdesk-join`.

Es wird kein Passwort erzeugt. Erstellst du den Server ohne SSH-Key, schickt Hetzner dir wie bei jedem Image ein
Root-Passwort per E-Mail.

## Firewall

Hängst du eine Cloud Firewall an, erlaube eingehend 22/tcp, 443/tcp, 3478/udp und 41642/udp, sonst erreichen deine Geräte
den Server nicht. Die Web-Oberfläche und die API sind nie im öffentlichen Internet; nur der Koordinationsserver des
Netzwerks und SSH sind es.

## Weitere Informationen

- [Anleitung: dein eigener Taskdesk-Server](https://github.com/taskdeskdev/taskdesk/blob/master/docs/deploy.md) (englisch)
- [Taskdesk auf GitHub](https://github.com/taskdeskdev/taskdesk), Support: [Issues](https://github.com/taskdeskdev/taskdesk/issues)
