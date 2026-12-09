Last updated: 2026-12-09 (#177 implementiert, Deploy steht aus — Neustart
erst nach Examensende).

## Sofort weiter mit

**Exam-Netz-Hardware weg (2026-12-09, nach Examensende).** Das USB-
Ethernet-Interface `enx7cc2c615cba8` (MAC `7c:c2:c6:15:cb:a8`) existiert
nicht mehr; der Dienst läuft deshalb nicht (ExecStartPre scheitert im
Auto-Restart-Loop — gewollte Absicherung, nicht verändern). Anliegen beim
Wiederanstecken:

1. **`doku`-Sperre prüfen und lösen!** Um 16:00:02 scheiterte die
   Exam-Ende-Freigabe (`OPNsense-API nicht erreichbar` — das Interface
   war schon weg). Die Sperre ist kein Selbstheiler; nach der Rückkehr
   des Prüfungsnetzes `GET /api/exammode` prüfen und ggf. freigeben
   (`doku enabled=0`).
2. Danach erst den Deploy von #177 (siehe unten): Restart, Journal-Check,
   `curl -sk "https://192.168.21.2/ldap?q=mai"` → Treffer, Abschluss-
   kommentar, Issue schließen.

**#177: Deploy nachholen (2026-12-09, implementiert, nicht deployt).**
Die Namenssuche starb im laufenden Examen erneut (Connect 14:25:11,
erste `NO_OBJECT`-Suche 14:57:52 nach 32:41 min idle, 30+ tote Suchen;
Live-Befund als Kommentar auf #177). Der Fix ist committet (`c7182ec`,
gepusht): `retryOnceOnLdapError` reconnectet genau einmal bei `NO_OBJECT`,
`ServiceClientFactory` recyclet idle Verbindungen nach 10 min
(`LDAP_IDLE_RECYCLE_MS`), bevor das AD sie abräumt. Abnahme: `check`/`lint`
grün, 478 Deno-Tests (Testlauf braucht `UPLOADTHING_TEST_ENV=
$HOME/.config/uploadthing/test.env`, siehe `PITFALLS.md`).

Noch offen:
1. `systemctl --user restart uploadthing` — **erst nach Examensende**,
   niemals im laufenden Examen (#172). Danach Journal prüfen
   (`journalctl --user -u uploadthing -n 20`, kein Watchdog-/Listener-
   Fehler, „Listening on https://192.168.21.2:443/").
2. Live-Check: `curl -sk "https://192.168.21.2/ldap?q=mai"` →
   Treffer-Buttons statt 0x20-Fehlerseite.
3. Abschlusskommentar auf #177 (Deploy-Zeitpunkt, Live-Check), dann
   Issue schließen (keine offenen Sub-Issues).

**Das Codebase-Audit ist gefiled (2026-11-01).** Epic **#167** trägt acht
Sub-Issues, formal verlinkt, Label `ready-for-agent`:

| Issue | Thema | Severity |
|---|---|---|
| #168 | OPNsense-**Root**-API-Key im Arbeitsbaum (`.env`, 644) — **Dateien entfernt 2026-11-01**, Rotation offen | high |
| #169 | Lehrer-Anmeldung von der MAC lösen; keine E-Mail mehr aus `/ldap`, Rate-Limit | high |
| #170 | Sitzungen an das Examen binden (Epoch, Ablauf, Logout), Marker fälschungssicher | high |
| #171 | Upload-Größe **vor** dem Parsen prüfen, Content-Sniffing härten (`file-type` 16.5.4) | high |
| #172 | Exam-Lebenszyklus zentralisieren; abgelaufene `running`-Sitzung beim Start abschließen | high |
| #173 | `config` nicht als Singleton, DB-Handle als Naht (Migration nicht beim Import) | medium |
| #174 | Importrichtung schärfen (`lib/` entkoppeln, Barrels, Template-Registry) | medium |
| #175 | Logik aus Routen, `Date` statt Anzeige-Strings in Services | medium |

Reihenfolge: #168 → #169 → #170 (Sicherheit), dann #171 → #172
(Verfügbarkeit), dann #173 → #174 → #175 (Struktur). Der Epic-Body enthält
Methode, Werkzeuge, Degradationen und die Liste der geprüft-sauberen
Punkte (Path Traversal, IDOR, SQL/LDAP-Injection, `appliance/`-Secrets,
nicht erreichbare Handlebars-/zod-/hono-Advisories).

**Behoben: der Fehlzustand aus dem Vortag.** `examstate` stand noch auf
`running` (`started_at=10:52:43Z`, 5400 s → Fenster endete 13:22:43), die
Sperrregel `doku` war `enabled=1`. Neustart am 2026-11-01 um 15:39
(0,037 s) → `stopped`, Sperre gelöst, `doku enabled=0`, MikroTik-Polling
läuft. **Ursache und Merke:** Ein Neustart während des Examens verwirft
die Sitzung und entwaffnet den Watchdog; wer den Zustand danach von Hand
wiederherstellt, hinterlässt nach Ablauf eine `running`-Zeile, die
niemand abschließt, samt scharfer Sperre. Das ist #172.

**Live belegt (2026-11-01, echtes 20-Minuten-Examen ohne Schüler):**
`#166`-Warnband „Du warst 1 Minute nicht im WLAN (1 Dropout)" und
Dateiname `…-DROPOUTS-1.md`, nach Exam-Ende Band leer, `POST /upload` →
403, Sperre `enabled=0`. Auf `/admin/events` über HTTP/2: `stand`,
`cards`, `tik`, `card-192-168-21-2` und `: ping`. Registrierungssperre im
Examen greift, Freigabe-Schalter wirkt.

**Offen bleibt die Sichtprüfung am echten Gerät** (unverändert die
Checklisten aus #163, #164 und #166 weiter unten): WLAN wirklich trennen,
gewählte Datei im Formular behalten, Laptop/Handy-Identitätswechsel,
„nicht anwesend"-Karte, Unterlagen-Push im Browser. Die Dropout-Zeile im
Audit war **geseedet**, kein echter Funkabbruch.

**#165 ist erledigt (2026-11-01, 12:49).** Die Sperrregel `doku` steht
jetzt auf `sequence 550`, also unter „LAN → (self)" und „LAN → INFRA";
DNS, GUI/SSH und die Connectivity-Checks überleben damit ein Examen.
Verifiziert bei **eingeschalteter** Sperre. Die Sperre selbst ist seit
dem Neustart um 15:39 **aus** (`enabled=0`); sie ist kein Selbstheiler —
läuft kein Examen, muss sie aus bleiben.

**#166 ist implementiert, aber noch nicht deployt.** WLAN-Dropouts sperren
die Abgabe nicht mehr; die Sperre `canResubmit()` ist entfernt. Was jetzt
gilt:

- `service/abgaben.examPresence(userId, currentIp, examStartedAt)` zählt ab
  der ersten Sichtung im Examensfenster über alle IPs des Schülers seit dem
  Exam-Start (`countMissed()` als reiner Kern). `dropouts` = zusammenhängende
  Blöcke fehlender Scans, `missed_minutes` = fehlende Scans × 1 Minute,
  `ip_change` = mehr als eine IP im Examen.
- `routes/upload.ts` hängt `-DROPOUTS-n` und `-IP-CHANGE` vor die
  Dateiendung und wirft keinen 403 mehr wegen einer WLAN-Lücke.
- Das Abgabe-Panel trägt das Band `#abgabe-dropouts` (Fragment
  `GET /abgabe-dropouts`); `DROPOUTS_CHANNEL` / `event: dropouts` auf
  `/events/exam` aktualisiert es nach jedem abgeschlossenen Scan, aber nur
  bei offenem Examen.
- Verifikation: `check`/`lint` grün, **472 Deno-Tests**. Commit
  `47b8d92` ist gepusht. **Deployt am 2026-11-01 um 13:09:11** — allerdings
  unfreiwillig während des laufenden Examens (ein Automatik-Job hat die
  `sqlite3`-Kopfzeile als Status fehlinterpretiert). Der Start setzte
  `examstate` auf `stopped` und löste die Sperre; um 13:11 wurde der
  Zustand von Hand wiederhergestellt: `examstate` wieder `running` mit
  unverändertem `started_at` (Ende 13:22:43 Ortszeit) und die Sperrregel
  über `setInternetActive(false)` wieder aktiviert (`getExamModeStatus`
  bestätigt „Sperre aktiv"). Zwischen 13:09 und 13:11 war das Internet im
  Prüfungsnetz offen; **keine Abgabe** fiel in dieses Fenster
  (`abgaben.at` 13:05–13:15 leer).

Offene Sichtprüfung zu #166 (nur mit echtem Examen):
1. WLAN am Schüler-Gerät trennen, wieder verbinden, abgeben → Abgabe geht
   durch, Dateiname trägt `-DROPOUTS-n` (und ggf. `-IP-CHANGE`).
2. Offene Schüler-Seite: nach dem nächsten Scan erscheint/aktualisiert sich
   das Warnband mit Minuten und Dropouts, die gewählte Datei im Formular
   bleibt erhalten.
3. Nach Exam-Ende verschwindet das Band; die Abgabe bleibt gesperrt
   (Exam-Fenster).

## Aus #164 (Sichtprüfung weiterhin offen)

**#164 ist deployt (2026-11-01, 11:40:18) und geschlossen.** Neustart
unter 1 s, Journal ohne Watchdog-/Listener-Fehler, `Listening on
https://192.168.21.2:443/`; der Start hat `examstate` auf `stopped`
gesetzt und die Sperre gelöst (wie vorgesehen). Live bestätigt:

- `GET /angaben-panel` → 200 mit `#angaben-panel` und ohne
  `#abgabe-panel`; die Startseite trägt `#angaben-panel` und
  `#angaben-list`.
- `POST /admin/unterlagen` (temporäre Datei, danach über die Route
  gelöscht) → `event: unterlagen` auf der offenen `/events/exam`-Verbindung;
  die Karte trug die Datei danach nicht mehr. Keine Reste in
  `~/uploadthing-data/unterlagen/`.
- `/admin/students` für Lehrpersonen 200, anonym 403; `/events/exam` ohne
  Sitzung 401, mit Sitzung über HTTP/2 `content-type:
  text/event-stream; charset=utf-8`, `cache-control: no-store`, kein
  `connection`/`transfer-encoding`, erster Frame `event: exam`.
- Knopf `#admin-exam-start` ist ohne Examen deaktiviert und ohne
  Startwerte gerendert; der aktive Zustand samt Startzeit-Übernahme ist
  im E2E-Test belegt.

**Offen ist nur die Sichtprüfung mit einem echten Examen** (keine
Schüler online, daher nicht jetzt prüfbar):

1. Panel offen lassen, Schülerin ruft ihre Seite erstmals am Tag auf →
   Kärtchen erscheint mit Namen, ohne Reload (neue Präsenz = Ereignis).
2. Abgabe nach einer alten (Mai-)Abgabe → Erfolg + „Abgabe"-Badge ≤ 1 s,
   **kein** Panel-Vollrender; die Presence-Zeile der Abgabe publiziert
   nicht.
3. Knopf „Seit Exam-Start" während des Examens: aktiv, ein Klick setzt
   Startzeit und URL (`starttime=…`) und rendert das Panel.
4. Unterlagen-Upload mit offener Schüler-Seite → Angaben-Karte zieht
   nach (heute serverseitig bewiesen, im Browser noch nicht).

**Merke für den nächsten Deploy:** `systemctl --user restart uploadthing`
setzt `examstate` auf `stopped` und löst die Sperre — niemals während
eines laufenden Examens.

## Aus #163 (weiterhin offen)

**#163 ist deployt (2026-11-01, 03:28:43).** Der Neustart brauchte unter 1 s
(kein `stop-sigterm`), das Journal zeigt keinen Watchdog- oder
Listener-Fehler und `Listening on https://192.168.21.2:443/`. Die
Migrationen liefen beim Start:

- `0003_tikscan` (3 Statements) — Backfill aus `DISTINCT ipfact.seen`,
  2592 Zeilen (≈ 43 h Polling-Historie).
- `0004_backfill_cookiepresents` (1 Statement) — Altregistrierungen sind
  jetzt Präsenzzeilen.

Am laufenden Dienst bereits nachgewiesen (HTTP/2, Lehrpersonen-Cookie):

- `/admin/events` → sofort `event: stand` mit `Stand: 03:29:00`; Header
  genau `content-type: text/event-stream; charset=utf-8`,
  `cache-control: no-store`, CSP gesetzt, kein `connection`/
  `transfer-encoding`.
- `/admin/tik-panel` → 200 mit
  `hx-disinherit="hx-select hx-swap hx-target hx-include"`.
- `/admin/student-card?ip=192.168.21.116&…` → 200 mit
  `id="student-card-192-168-21-116"` und
  `hx-trigger="sse:card-192-168-21-116"`; unbekannte IP im Zeitraum → 204.
- `/admin/students` enthält `sse-connect="/admin/events"` (1×),
  `hx-trigger="sse:cards"`, `hx-trigger="sse:tik"`, `sse-swap="stand"`.

Offen ist die **Sichtprüfung am Gerät** (die Frames `cards`, `card-<slug>`
und `tik` sind im Betrieb noch nicht beobachtet worden, nur `stand`):

1. **Identitätswechsel am Laptop und am Handy.** Auf `/admin/students`
   erscheint nach der Anmeldung einer anderen Person an derselben IP das
   Panel genau einmal neu (`sse:cards`), das alte Kärtchen verschwindet und
   das neue steht an der richtigen Stelle — ohne Reload.
2. **Stiller Dauer-Ping.** Eine angemeldete Seite mehrere Minuten offen
   lassen: keine weiteren Presence-Zeilen (der Verbindungsaufbau selbst
   darf eine schreiben), kein Panel-Refresh, der Stand läuft weiter (nur
   `stand`-Frames, `: ping` nach 20 s).
3. **Eine Abgabe, ein Kärtchen.** Eine Abgabe löst genau **einen**
   `/admin/student-card`-Request aus (kein Panel-Render); die
   „Abgabe"-Badge erscheint im richtigen Kärtchen.
4. **„Nicht anwesend" nach fehlendem Scan.** Ein Poll ohne die IP setzt
   `text-bg-danger` „nicht anwesend" am Kärtchen; „Fehlte X mal"
   (`text-bg-warning` ab 1) bleibt davon getrennt.
5. **Leerer Scan.** Ein Poll ohne einen einzigen Client legt eine
   `tikscan`-Zeile an; alle im vorigen Scan anwesenden Kärtchen gehen als
   Übergang auf „nicht anwesend" (ein `card-<slug>` je IP), und
   `missed_count` zählt den leeren Scan mit. Nachweis:
   `SELECT at FROM tikscan ORDER BY at DESC LIMIT 5`.
6. **Offenes Detail friert nur das Panel ein.** IP-Detail-Modal offen
   lassen: Kärtchen ziehen weiter nach, `#admin-refresh-pending` zählt nur
   Panel-Swaps, beim Schließen wird einmal nachgeholt.
7. **h2-Beweis für den Admin-Kanal.** `/admin/events` mit einem
   Lehrpersonen-Cookie über HTTP/2: `stand` beim Verbinden, danach
   benannte Frames (`cards`, `card-<slug>`, `tik`), `: ping` nach 20 s,
   Antwort-Header nur `content-type: text/event-stream; charset=utf-8` und
   `cache-control: no-store`; für Schüler 403.

**Der Deploy von #161 ist durch (2026-10-31, 13:08:58).** Phasen 2–6 laufen auf dem
Dienst; der Neustart brauchte unter 1 s (kein `stop-sigterm`), Journal ohne
Watchdog- oder Listener-Fehler, `Listening on https://192.168.21.2:443/`.
Damit ist auch der h2-Beweis für den Exam-Kanal geführt, den die Tests nicht
führen können:

- `/events/exam` über HTTP/2 → sofort `event: exam` mit
  `server_now_ms`/`ends_at_ms`/`open`; Antwort-Header genau
  `content-type: text/event-stream; charset=utf-8` und
  `cache-control: no-store` (kein `connection`, kein `transfer-encoding`),
  CSP bleibt gesetzt. Ohne Sitzung 401.
- `/admin/events` → 403 für Schüler; für Lehrpersonen war beim Deploy
  `event: activity` plus `: ping` nach 20 s zu sehen. Seit dem #163-Deploy
  ist `event: stand` im Betrieb bestätigt; die ereignisgetriebenen Frames
  `cards`, `card-<slug>` und `tik` brauchen eine echte Aktivität und sind
  deshalb noch nicht beobachtet — siehe Punkt 7 oben.
- **Cookie-Name in dieser Installation: `uploadthing`** (`COOKIE_NAME` in
  `~/.config/uploadthing/uploadthing.env`), nicht `ut_session` (das ist nur
  der App-Default).

Offen ist außerdem noch die **Sichtprüfung aus #161 Phase 1**:

`/admin/application` → Examen starten → die Karte „Anmeldung während des
Examens" ist da; Schalter an → `#exam-warning-registration` mit „Seit
HH:MM"; Schalter aus → Balken weg. Stopp und Internet-Schalter fragen nicht
mehr nach. Der Panel-Zustand zieht ohne Klick nach, das Abgabe-Panel
wechselt beim Exam-Start/-Ende von selbst, und auf `/admin/students` steht
„Stand HH:MM:SS" mit dem Ereignis-Zähler; ein offenes Detail friert den
Panel-Swap ein und zählt mit.

**#161 und #162 sind geschlossen** (SSE-Umbau inklusive Anmelde-Freigabe als
Schalter; Namenssuche: Server-Antwort ≠ Ausfall, ein begrenzter
Transport-Retry, injizierbarer Searcher). Die betrieblichen Abnahmen unten
bleiben unverändert offen.

Nebenbefund, erledigt: Der E2E-Test „Geschlossene Abgabe-Karte prüft bei
Hover und Klick (#160)" ist mit dem Trigger entfallen; an seine Stelle
treten die Push-Tests (Exam-Start/-Ende ohne Interaktion, Admin-Panel ohne
Klick, Badge ohne Reload, offenes Detail friert ein).

## Betriebliche Abnahmen (unverändert)

1. **Security-Header im Betrieb prüfen:** Der Header ist am 31.10. nach
   dem Neustart per `curl -sSI https://tst.spengergasse.at/` bestätigt
   (`upgrade-insecure-requests`). Offen ist nur der Blick am
   Schüler-Gerät, ob das „Not secure"-Badge nach einem Hard Reload
   (Strg+Shift+R) verschwunden ist; eine bereits gecachte Seite hat den
   Header nicht.
2. **Handy-Test der Sperre** im Prüfungs-WLAN: Regel `doku` scharf
   schalten → `example.com` scheitert, `learn.microsoft.com` geht →
   wieder aus. Nur von einem Client im Prüfungsnetz prüfbar, nicht vom
   Dell.
3. **Lehrer-Login vom Dell** einmal mit echten LDAP-Daten bestätigen
   (`ADMIN_IPS` enthält `192.168.21.2`).
4. **Zertifikat erneuern** bis 2027-01-12 (Erinnerung Dezember);
   Checkliste in `OPERATIONS.md`, Abschnitt „Zertifikats-Checkliste".

## Offene Entscheidungen

- **Anonyme Namenssuche.** `/ldap` liefert ohne Anmeldung Namen und Klasse
  ab drei Zeichen — gewollt für die Anmeldung (#146), aber damit
  aufzählbar. Optionen in `DECISIONS.md` („Offen — anonyme Namenssuche").
- **Restore-Probe auf einer Wegwerf-VM.** Die XML-Ebene ist geprüft
  (Chiffrat entschlüsselt, byte-identisch zur Live-Config, alle Regeln
  und Benutzer enthalten). Das Rückspielen in eine laufende OPNsense
  fehlt. Checkliste in `OPERATIONS.md`; erster Start **nur** mit
  „Not attached", sonst kollidiert `192.168.21.1` mit der produktiven
  Sense.
- **GPG-Key ohne Passphrase.** Entschlüsseln der Backups läuft ohne
  Rückfrage. Eine Passphrase würde bedeuten, dass ein Restore nicht mehr
  unbeaufsichtigt möglich ist. Entscheidung steht aus, Risiko ist in
  `OPERATIONS.md` notiert.

## Was in dieser Session passiert ist

- **#176: „kein Weg zum Verzeichnis" wird als solches gemeldet.** Auslöser
  war ein echter Betriebsbefund: die Namenssuche scheiterte am 2026-11-17
  von 09:04 bis 09:12 mit `connect ENETUNREACH 193.170.108.8:636`, weil
  NetworkManager beide Kabel getrennt und das graue erst um 09:12:09 einen
  DHCP-Lease hatte — der LDAP-Server lief durchgehend. `LdapTransportError`
  trägt seitdem den Socket-Code (`code`), `socketCode()` liest ihn,
  `isMissingRouteError()` trennt `ENETUNREACH`/`EHOSTUNREACH`/`ENETDOWN`/
  `EHOSTDOWN`/`ENOTFOUND`/`EAI_AGAIN` von `ECONNREFUSED`/`ECONNRESET`,
  `retryOnceOnTransportError()` schreibt `LDAP: kein Weg zum Verzeichnis
  (ENETUNREACH) — Uplink/Route prüfen` ins Journal und
  `searchFailureMessage()` sagt „Der Server hat gerade keine Verbindung
  zum Schulnetz" statt „nicht erreichbar". Commit `b6c09f9`; Abnahme:
  `check`/`lint` grün, **474 Deno-Tests**. Deployt 09:52:13 (Neustart
  setzte `examstate` auf `stopped`, die Sperre war ohnehin aus);
  `GET /ldap?q=Ernst` → 200 mit Treffer, Journal ohne LDAP-Fehler.
  Prüfsequenz für den nächsten Fall steht in `PITFALLS.md`.

- **#164: Forensikkarte ohne Heuristik, WLAN-Sperre im Examen,
  Unterlagen-Push, „Seit Exam-Start".** `middleware/session.ts` publiziert
  `cards` bei `presence.inserted && !is_admin` (Ausnahme `POST /upload`);
  `service/user.ts` ebenso bei jeder neuen Anmelde-Präsenz.
  `service/abgaben.canResubmit()` bekam `examStartedAt` und prüft nur
  Abgaben im laufenden Examen; `routes/upload.ts` liefert
  `service.exam.getState()?.started_at`. Neuer `UNTERLAGEN_CHANNEL`,
  `publishUnterlagenChanged()`/`subscribeUnterlagen()`, Publikation in
  `service/unterlagen.ts`; `routes/events.ts` schreibt `event: unterlagen`
  auf dem bestehenden Exam-Stream. Neues `templates/angaben.hbs` (Partial
  in `home.hbs`, Wurzel `#angaben-panel`), `GET /angaben-panel`, und
  `static/events.js` tauscht nur die Karte (`outerHTML`, In-Flight-Schutz,
  ein Nachholen nach Reconnect). `templates/admin.hbs` bekam den Knopf
  `#admin-exam-start` samt Alpine-Methode `useExamStart()`; die
  Startwerte rendert `routes/admin.ts` aus `started_at`. Tests: 10 neue
  Deno-Tests (Middleware-Präsenz ×3, `canResubmit` ×3, Unterlagen-Kanal
  ×2, `register`, `/angaben-panel`, `event: unterlagen`, Knopf,
  Upload-Regression) und 2 E2E-Tests. Verifikation: `check`/`lint` grün,
  **462 Deno-Tests, 24 E2E-Tests**.
- **#163: Admin-Kärtchen als Push-Komponenten (vier Commits).**
  `ccd3468` Scan-Achse `tikscan` (Migration `0003`, Backfill aus
  `DISTINCT ipfact.seen`), `is_stale`/`missed_count`/`canResubmit()` aus
  Scans (auch leeren), `for_ip` und Cleanup auf der Scan-Achse
  (`ADMIN_STALE_MINUTES` entfernt). `f04b56f` Registrierung ist Präsenz:
  `recordPresence()` mit `{inserted, identityChanged}`, `cookiepresents`
  als alleinige Attributionsquelle, Lehrpersonen-Ausnahme in der
  Session-Middleware entfernt, Migration `0004` backfillt
  `registrations` → `cookiepresents`. `4fd95b0` Admin-Kanal transportiert
  Komponenten (`cards`, `card-<slug>`, `tik`) plus `stand`, `scanDelta`
  nur bei Übergängen, Fragmente `/admin/student-card` (204 ohne Zeile) und
  `/admin/tik-panel`, `parseAdminRange`, Partials, `ipSlug`, Badge „nicht
  anwesend". `b37ca4d` `htmx-ext-sse` 2.2.4 vendort, `sse-connect` am
  Admin-Container, `sse:cards`/`sse:card-<slug>`/`sse:tik` als Trigger,
  `sse-swap="stand"`, Freeze nur für Panel-Swaps, `data-exam-events` am
  `<main>` samt Reconnect nach HTMX-Login, Admin-`EventSource` aus
  `static/events.js` entfernt. `17cc8ec` Doku. `61c5b09` Review-Fixes:
  der MikroTik-Streifen erbte `hx-select` des Panels und löschte sich beim
  ersten `sse:tik`-Frame selbst (wirksame Sperre sitzt am Panel, die Zeile
  am Streifen dokumentiert sie; E2E mit Negativbeweis), „nicht anwesend"
  auch am Unbekannt-Kärtchen, `insertScan` sitzt jetzt in `pollOnce` vor
  `register` (injizierbare `recordScan`-Naht), Inline-Styles in
  `ui-shell.css`, `TEACHER_CLASS` statt Literal, `ipSlug`-Helper wird
  wirklich benutzt. Verifikation: `check`/`lint` grün, **452 Deno-Tests,
  22 E2E-Tests** (vorher 407/17). **Deploy durch (03:28:43), Sichtprüfung
  offen.** Beschlossene Abweichungen: Scan-Delta nur bei Übergängen,
  `tikscan` mit einem Jahr Cutoff, Backfill mit umgesetzt.
- **#161 Phasen 2–6: Server-Push statt Polling (SSE).** Vier Commits
  (`718ffca`, `2a08d97`, `6f04b50`, `2dc12a0`): (1) Presence-Zeilen
  dedupliziert (`COOKIE_PRESENT_MIN_INTERVAL_MS = 30_000`, `recordByEmail`
  meldet den echten Insert) und `/static/*` von der Presence ausgenommen;
  (2) `lib/event_hub.ts` (zwei Kanäle `exam`/`activity`, Seq-Zähler, kein
  Event-Log), `lib/sse.ts` (eigener `Response` — `streamSSE` setzt
  `Connection`/`Transfer-Encoding`, über HTTP/2 verboten; Heartbeat
  `: ping` alle 20 s unref'd; `closeAllStreams()`), `service/events.ts`
  (Snapshots, 1-s-Koaleszierung) und `closeAllStreams()` +
  `exam_watchdog.disarm()` als erste Schritte im Shutdown; (3) Exam-Kanal
  `GET /events/exam` mit Watchdog für den pünktlichen Abschluss und
  `ends_at_ms` aus der exakten Restzeit, Client `static/events.js`
  übernimmt Countdown (Serveruhr-Offset) und Panel-Swap; (4) Admin-Kanal
  `GET /admin/events` statt `every 15s`, `hx-trigger="admin-refresh"`
  (seit #163 `sse:cards`),
  Freeze-Badge `#admin-refresh-pending` und „Stand HH:MM:SS".
  `ADMIN_REFRESH_SECONDS` ist aus `lib/config.ts`, `README.md` und
  `.env.example` entfernt. Abnahme: 407 Deno-Tests, 17 E2E-Tests,
  `check`/`lint` grün.
- **#162: LDAP — Server-Antwort vom Transportfehler trennen.**
  `repo/ldapuser.ts` wirft `LdapServerResponseError` (numerischer
  Result-Code aus ldapts' `ResultCodeError`) bzw. `LdapTransportError`,
  erlaubt genau **einen** Neuversuch nur bei Transportfehlern und baut den
  Client mit 5-s-Frist auf; die `while (true)`-Schleife ist weg.
  `service/ldapuser.searchFailureMessage()` meldet „am Server gescheitert
  (LDAP-Code 0x…)" statt pauschal „nicht erreichbar";
  `searchLoginCandidates(term, searcher)` macht den Fehlerzweig ohne
  echtes Verzeichnis testbar. Commit `2233956`.
- **#161 Phase 1: Anmelde-Freigabe als Schalter.** Das 5-Minuten-Fenster
  aus #146 ist ersetzt: `registrationAllowed` + `registrationOpenedAt` in
  `service/exam.ts`, Reset nur in `start()` und `finishExam()`, `pause()`
  unberührt. Neuer Endpunkt `POST /api/exam/registration` (Spiegel von
  `/api/exammode`), Antwort ist das ganze `#exam-admin-panel`. Der
  Warnbalken `#exam-warning` hat jetzt zwei Zeilen
  (`#exam-warning-internet`, `#exam-warning-registration` mit
  „freigegeben seit"), berechnet in `buildExamHazards()`;
  `buildExamPanelData()` ersetzt die doppelte Panel-Konstruktion aus
  `routes/admin.ts` und `routes/api.ts`. Drei `hx-confirm` entfernt
  (Stopp ×2, Internet-Schalter), die fünf Datenlösch-Rückfragen bleiben.
  Entfernt: `POST /api/exam/registration-window`,
  `buildRegistrationWindowPanel()`, `templates/admin-registration-window.hbs`,
  der Wrapper in `home.hbs`, `registration_window_html`. Commit `dde6330`;
  366 Deno-Tests, 13 E2E-Tests (damaliger Stand), `check`/`lint` grün.
- **LDAP-Aussetzer → #162.** Ein Request der Namenssuche scheiterte um
  12:05:01 mit `NO_OBJECT` (AD-Antwort, kein Netzausfall), die App zeigte
  „nicht erreichbar"; derselbe Prozess band sofort neu, danach lief alles.
  Ursache im Code: Hintergrund-Reconnect + pauschale Fehlermeldung; kein
  Test für den Fehlerzweig. Behoben in `2233956` (siehe oben).
- **`AGENTS.md`: Restart-Pflicht.** Neue Sektion „Restart After Code
  Changes" — nach Änderungen an `main.ts`, `lib/`, `middleware/`,
  `routes/`, `repo/`, `service/`, `templates/` oder `.env` muss
  `systemctl --user restart uploadthing` laufen.

- **Security-Header gegen das „Not secure"-Badge.** Chrome zeigte bei
  `tst.spengergasse.at` trotz gültigem Let's-Encrypt-Zertifikat
  (14.10.2026–12.01.2027, TLS 1.3, HTTP/2) und leerem DevTools-Panel
  „Not secure" mit „Certificate is valid" im Bubble — der Chrome-State
  `WARNING`, also **Mixed Content** oder ein Formular mit `http://`-Ziel.
  Die Instanz liefert nachweislich keine `http://`-Referenz aus (HTML,
  `theme.css`, `ui-shell.css`, `ibm-plex-sans.css`, Templates; Port 80
  zu, keine iframes/CDNs), der per CDP ausgelesene
  `Security.visibleSecurityStateChanged` meldet `secure`. Der Auslöser
  saß also im Client (alter Cache vor dem Umzug auf den Dell, Extension
  oder Proxy). Neu: `middleware/security_headers.ts` setzt auf **jeder**
  Antwort `Content-Security-Policy: upgrade-insecure-requests` und hebt
  damit eingeschleuste http-Ressourcen auf https. **Bewusst kein HSTS**
  (Begründung in `CONVENTIONS.md`: kein http-Dienst, aber die
  „Trotzdem fortfahren"-Notbremse muss wegen der manuellen
  Zertifikatserneuerung bleiben). Vier Tests in
  `middleware/security_headers_test.ts` plus eine Endpoint-Zeile;
  360 Deno-Tests, `check`/`lint` grün.

- **#160:** Das Abgabe-Panel wertete `exam_open` einmal beim Rendern aus —
  wer die Seite vor dem Exam-Start geladen hatte, sah dauerhaft nur den
  Hinweis und musste neu laden. Die geschlossene Karte prüfte damals bei
  Hover **und** Klick gegen den neuen Fragment-Endpunkt `GET /abgabe-panel`
  (nur `buildPanel`) und tauschte sich gegen das Formular; **seit #161
  entfällt der Trigger**, den Wechsel schiebt SSE, der Fragment-Endpunkt
  bleibt. `throttle:3s`
  verhindert die Request-Schleife (der Swap ersetzt den Knoten unter dem
  Cursor), `click` ist der Touch-/Tastaturweg; die Trigger-Attribute
  existieren nur im geschlossenen Zweig, damit bei offenem Formular keine
  gewählte Datei verloren geht. Endet das Examen bei offenem Formular,
  bleibt `POST /upload` bei 403 und `htmx:responseError` holt das Panel neu.
  Dabei fiel auf, dass `Alpine.initTree` im afterSwap-Handler nur
  `#app-content` initialisierte — Countdown und Dateiname standen nach
  jedem Panel-Swap still; jetzt auch für `#abgabe-panel`. Im selben Zug
  Alpine 3.15.12 → 3.17.5 (htmx bleibt 2.0.10, letzte 2.x). 355
  Deno-Tests, 12 E2E-Tests, `check`/`lint` grün. Issue #160 ist
  geschlossen.
- Der Anomalie-Test auf `/admin/students` scheiterte reproduzierbar
  außerhalb der Schulzeit (die Route rastet den Zeitraum auf `spg_times`
  ein, das Fenster liegt dann in der Zukunft); er gibt den Zeitraum jetzt
  explizit mit. Siehe `PITFALLS.md`.

- **#158:** Kopf und erste Zeile darunter hatten 0 px Abstand —
  Navigation und Namenskarte klebten an der Hero-Karte (gemessen bei
  390 und 1280 px). Jetzt `body > header { padding-bottom: 0.5rem }`.
  Im Handy-Portrait bricht der Kopf nicht mehr in drei Zeilen
  (unsichtbarer Platzhalter / h1 / Schalter), sondern umbricht selbst:
  `flex-wrap-reverse` schiebt den Schalter über den Hero, sobald der
  Titel nicht mehr daneben passt; der Platzhalter-Button ist entfallen.
  Der Kopf schrumpft von 124 auf 85 px. Der Kopf nutzt
  außerdem `container px-2` wie `<main>` und fluchtet dadurch bei
  1280 px (1124 px statt 1264 px). Elf UI-Stellen siezten noch
  (Toasts, `hx-confirm`, 4xx) und duzen jetzt; `test/ui_copy_test.ts`
  verbietet formelle Anrede in Templates und Routen-Meldungen.
  Abnahme: E2E misst Abstände, Schalterposition und Kantenflucht;
  354 Deno-Tests, 10 E2E-Tests, `check`/`lint` grün.

- **#157:** `/admin/application` ist ein Gruppendashboard: drei thematische
  Gruppen (Prüfung / Unterlagen / Zugang & System) als
  `col-12 col-lg-6 col-xxl-4`, also drei Spalten ab `xxl`, zwei ab `lg`.
  Rausgeflogen sind der äußere Riesen-Card, die `col-xl-8`-Zentrierung der
  Formulare, alle `*-lg`-Controls, sechs leere Flex-Wrapper um einzelne
  Überschriften und die Tabellen (jetzt `list-group`). Die Erfolgsmeldung
  steht über dem Raster. Der Zeitfilter auf `/admin/students` ist eine
  Zeile statt eines ~300-px-Blocks; Ids, Feldnamen und Alpine-Logik sind
  unverändert. Abnahme: E2E-Test misst die Spaltengeometrie (1600 px drei,
  1000 px zwei), Endpoint-Test prüft Gruppen-/Karten-Ids und die Position
  der Erfolgsmeldung. 352 Deno-Tests, 9 E2E-Tests, `check`/`lint` grün.

- **#156:** Der Signalhandler beendet den Prozess jetzt selbst
  (`lib/shutdown.ts`): Polling stoppen → HTTP auslaufen → SQLite
  schließen → `Deno.exit(0)`, Watchdog 10 s, zweites Signal = sofort.
  Gemessen unter 0,1 s statt 20 s; kein SIGKILL mehr im Journal.
- **#155:** Der Hero im Kopf ist ein Link auf `/`. `/whoami` war für
  Schüler eine Sackgasse — keine Navigation (`nav.hbs` rendert nur für
  Admins), Anmeldesperre im Examen, also nur noch Browser-URL-Editieren.
  Boost-Swaps scrollen wieder nach oben (`window.scrollTo`; das alte
  `#app-main.scrollTo` war seit #154 tot). Abnahme: Endpoint-Tests auf
  `/` und `/whoami`, E2E-Upload-Flow um Badge → `/whoami` → Hero
  erweitert. 347 Deno-Tests, 8 E2E-Tests, `check`/`lint` grün.
- Epic #141 (Exam-Infrastruktur 2026/27) abgeschlossen: #133, #134,
  #142–#149, #135 sowie die im Code-Review gefundenen #151–#154 sind zu.
  #150 (htmx-4-Migration) wurde aus dem Epic gelöst und bleibt für
  Februar 2027 liegen.
- **Verhalten geändert (bitte nicht zurückdrehen):** kein „Abmelden" und
  kein `/logout` mehr — die Sitzung ist langlebig, der Namenswechsel läuft
  über die Karte „Angemeldet als … · Ändern" (`/whoami`), die jetzt alle
  Angemeldeten sehen. Das Scroll-Layout ist normales Dokument-Scrolling
  mit sticky Kopf (eine Scrollfläche, keine Höhen-Offsets). Beides steht
  in `docs/ai/DECISIONS.md`.
- **#144** auf der Sense durchgezogen: Cronjob `scan scan` per API
  (`/api/cron/settings/delJob`, dann `configctl cron restart`),
  `/root/examsense`, `/root/bin`, `/usr/local/sbin/exammode.sh`,
  `actions_scan.conf`, `actions_exampy.conf`, `nmap_cron.sh`,
  `rc.d/uploadthing`, `/home/georg/uploadthing` und die veraltete
  `uploadthing.db` gelöscht; configd neu gestartet. `find` über `/root`,
  `/usr/local`, `/home/georg` findet keine Reste.
- **Sicherungen vor der Löschung** liegen in `~/uploadthing-archive/`
  (Modus 700): `examsense-2026-10-30.bundle` (Git-Historie, HEAD
  `9583565`), `examsense-2026-10-30.tar.gz` (Checkout) und
  `legacy-uploadthing-2026-10-30.tar.gz` (altes App-Verzeichnis inkl.
  DB und `.env` der Sense).
- **MikroTik:** `service-monitor` entfernt, `uploadthing` strikt auf
  `192.168.21.2/32`. SSH als `admin` auf `tik` funktioniert
  schlüsselbasiert.
- **GitHub:** `georgernstgraf/examsense` entarchiviert und gelöscht.
- **#149:** Benutzer `uploadthing-api` (uid 2000, Scope `user`,
  Shell `nologin`, einziges Privileg `page-filter-api`) angelegt, Key in
  die Produktions-`.env`, Dienst neu gestartet und im Log verifiziert.
  `/root` auf 750. Der Root-Key bleibt nur für den Menschen.
- **#148:** `scripts/backup-config.sh`, Chiffrat
  `appliance/backups/config-2026-10-30.xml.gpg` + `MANIFEST`. Die
  Redaktion deckte `<apikeys>` und `<user_apitoken>` **nicht** ab — die
  Key-Hälften lagen im öffentlichen `config.redacted.xml`. Filter
  erweitert, Snapshot neu erzeugt.
- **#135:** `deno task e2e` mit sechs Browser-Tests (Chromium, eigene
  Wegwerf-DB, Port 8099). Dabei ein echter Defekt gefunden und in #151
  behoben: `hx-disabled-elt="this"` wirkt nicht, wenn `hx-post` am
  `<form>` hängt.

## Kontext, der leicht verloren geht

- Die App läuft **auf dem Dell**, gebunden auf `192.168.21.2:443`; die
  Sense macht nur noch Firewall/DNS/DHCP. Der Dell hängt
  default-route-mäßig am grauen Kabel, das gelbe Interface trägt das
  Prüfungsnetz.
- **Sense ist ein VirtualBox-Gast auf dem Dell** (`sense-zvol-georg`).
  Sie läuft nur zu Prüfungs-/Wartungszeiten; „Daten seit Tagen alt" ist
  normal, kein Vorfall. `VBoxManage list runningvms` zeigt den Zustand.
- **DNS:** Unbound beantwortet Port 53, dnsmasq nur DHCP (Port 67).
  dnsmasq-Einträge mit `hwaddr` sind DHCP-Reservierungen — der
  `dell`-Eintrag trägt deshalb die USB-MAC (`7c:c2:c6:15:cb:a8`).
- **TLS:** Zertifikat in `~/certs/tst.spengergasse.at/`; Deno liest es
  nur beim Start, also nach jeder Kopie `systemctl --user restart`.
- **API-Zugang:** App-Key in der Produktions-`.env`; Root-Key in
  `~/sense.internal_root_apikey.txt` (600). API-Aufrufe gegen
  `https://sense.internal` brauchen `DENO_CERT` bzw. `-k` auf der
  Kommandozeile.
- **`GET /api/firewall/filter/getRule/{uuid}`** antwortet auf 26.7
  immer `[]`; gelesen wird über `POST …/searchRule`.
- **OPNsense-API-Falle:** `CSVListField`-Felder (z. B. `priv` bei
  `auth/user/set`) wollen einen Komma-**String**, kein JSON-Array — sonst
  kommt nur „Unexpected error" ohne Log.
- **`scripts/test-with-server.sh`** killt alles auf Port 8000, auch einen
  fremden Dev-Server.
- Der Dell hat **nur** `192.168.21.1` als DNS; ist die Sense aus, ist der
  Dell offline, was Namensauflösung betrifft.

## Nach dem Epic

- **#150** htmx-4-Migration (Februar 2027) — die E2E-Suite ist die
  Abnahme dafür.
- Runtime-Frage nach der Saison 2026/27 (Deno-Deprecation).
