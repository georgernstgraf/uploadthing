# PITFALLS

## Test Environment In Dev Checkout

- **Der Testlauf braucht auf dem Dell `UPLOADTHING_TEST_ENV` (Stand
  2026-12-09):** die `.env` im Arbeitsbaum trägt seit #168 nur noch
  Platzhalter (`ABGABEN_DIR=/pfad/zu/abgaben`); `deno task test` bootet
  den Testserver dann mit `PermissionDenied: mkdir '/pfad/zu/abgaben'`
  und ~50 Endpoint-Tests scheitern in 0–1 ms — kein Codefehler. Abhilfe:
  `UPLOADTHING_TEST_ENV=$HOME/.config/uploadthing/test.env deno task test`
  (dann 478 Tests grün). Die `.env` im Arbeitsbaum ist bewusst unbenutzbar
  (#168), nicht kaputt.
- `scripts/test-with-server.sh` sourced lange nur `.env`, während die
  Pflichtvariablen `ABGABEN_DIR`/`UNTERLAGEN_DIR`/`COOKIE_SECRET` nur in
  `.env.local` standen: `deno task test` starb beim Start mit
  `requireEnv()`-Fehlern (11 Module, 60/71 Tests).
- `.env.local` wird von Deno nicht geladen; wer neue Pflichtvariablen
  einführt, muss sie in `.env` (und `.env.example`) nachziehen.
- Läuft `deno task test` mit `no such table: …`, fehlt die Migration im
  lokalen `DATABASE_URL`-Ziel: `deno task db:migrate` ausführen (nicht die
  Tabelle von Hand anlegen). Normalerweise passiert das nicht, weil der
  App-Start die Migrationen mitzieht.
- **Port-Mismatch:** `scripts/test-with-server.sh` startet den Testserver
  auf `LISTEN_PORT` aus `.env`, die Endpoint-Tests lesen ihre Basis-URL
  aber aus `test/endpoints.json` (`http://localhost:8000`). Weicht der
  Port ab (auf `think` ist `LISTEN_PORT=8001`), scheitern ~48
  Endpoint-Tests in 0–1 ms. Abhilfe ohne `.env`-Änderung:
  `TEST_BASE_URL=http://127.0.0.1:8001 deno task test`.
- Auf `think` bleibt zusätzlich „GET /admin/events: stand-Frame und
  benannte Komponenten (#163)" rot (SSE, zeitabhängig) — unabhängig von
  der Port-Frage, reproduzierbar auch ohne lokale Änderungen (461 statt
  462 grün). Auf dem Dell-Checkout nicht geprüft, weil
  `scripts/test-with-server.sh` den laufenden Dienst auf dem Port
  abschießt.

## Fail-Strict Configuration

- Config is fail-fast: all required env vars are validated at module load time via `requireEnv()` and `parseRequiredIpList()`.
- Do not add new optional env vars with silent fallbacks for security-relevant or operation-critical settings; use `requireEnv()` instead.
- The `!` non-null assertion pattern is no longer sufficient; use `requireEnv()` so the error message describes which variable is missing.
- If `deno task start` fails immediately with a German error message, check that all required env vars in `lib/config.ts` are present in the environment.

## Outdated Testing References

- Ignore old guidance that mentions `deno task testdb` or `main_test_db.ts`; they are not part of the current workflow.
- `main_test.ts` is only a placeholder and not the active test harness.
- The required validation commands are `deno task check`, `deno task lint`, and `deno task test`.

## Formular-Validierung mit zod-form-data

- `zfd.text()` macht aus einem **leeren** Formularfeld `undefined`, nicht
  `""`. Ohne `required_error` liefert Zod dann `"Required"` und die
  englische Meldung landet in der deutschen UI. Bei Pflichtfeldern deshalb
  `z.string({ required_error: "<deutsche Meldung>" })` setzen und die
  Meldung zusätzlich bei `.min(1, …)` wiederholen (für reine
  Leerzeichen-Eingaben).

## IP Trust Assumptions

- Do not introduce logic that trusts `X-Forwarded-For` or similar headers without an explicit architectural change.
- The admin and audit model depends on the socket IP from `c.env.info.remoteAddr`.

## Admin Role Assumptions

- Admin access is inferred from `remoteuser?.klasse === "LehrendeR"` via
  `service/user.isTeacher()`. Since #147 a teacher may additionally log in
  from an approved device MAC (table `adminmac` or `ADMIN_MACS`) when the
  socket IP is not in `ADMIN_IPS`; that device approval never grants admin
  rights on its own. Do not assume there is a separate role table or
  permission framework.
- Do not re-check the MAC/IP gate on every request: the restriction belongs
  to the login (`routes/auth.ts`), so a failing Tik poll cannot strip admin
  rights from a running session.
- The MAC for an IP comes from the newest `ipfact` row with a MAC. Never add
  a Tik call to the request path (login latency, five-second timeout, Tik
  outages).

## Persistence Gotchas

- Persistence is deliberately split: Drizzle owns the schema, everything at
  runtime is hand-written SQL through `@db/sqlite` (`repo/*.ts`). Do not
  describe the app as ORM-based, and do not move repositories onto a query
  builder "while we are at it".
- Repositories using direct SQLite prepared statements expect UTC ISO timestamps.
- Do not hand-edit index/drop-index migration SQL when the change belongs in
  Drizzle schema state; change `drizzle/schema.ts` first and generate the
  migration with `deno task db:generate --name <migration_name>`.
- `DATABASE_URL` stays Prisma-compatible: `file:../uploadthing.db` is resolved
  relative to the former `prisma/` directory (`lib/dbpath.ts`). Resolving it
  anywhere else opens the wrong database and surfaces missing-table errors
  like `no such table: ipfact`.
- Never mark a migration as applied by hand and never edit
  `drizzle/meta/`. If a migration went in wrong, restore the DB backup and
  fix the migration forward.

## Upload Safety

- Uploaded filenames must go through `safeFileComponent` and versioned path handling.
- Do not add raw path joins or trust user-provided filenames.
- Upload behavior is constrained by `MAX_UPLOAD_MB`, `PERMITTED_FILETYPES`, and filesystem directories from env.
- `PERMITTED_FILETYPES` starts from env but can be changed at runtime by admins, so do not assume it is immutable after process start.
- Unterlagen (`/admin/unterlagen`, #134) have their **own** list
  `UNTERLAGEN_PERMITTED_FILETYPES` (default `md`). Never validate
  Unterlagen against `PERMITTED_FILETYPES` — that one describes student
  submissions and is runtime-editable in the admin UI.
- Unterlagen are replaced, not versioned: `getVersionedPath` belongs to
  `ABGABEN_DIR` only. The Unterlagen directory stays flat, and
  `service/unterlagen.remove()` only accepts names that exist as plain
  files in the directory listing (no `..`, no separators, no symlink
  targets).
- A file in `UNTERLAGEN_DIR` that is not a regular file (symlink,
  directory) must never be opened for writing; `upload()` refuses it.

## Test Suite Sharp Edges

- `deno task test` starts the app through `scripts/test-with-server.sh` and then runs `deno test -A --env-file`.
- The repository root `vacuum.db` is intended to remain a clean slate; never write into it directly.
- When a writable test or local database is needed, copy `vacuum.db` to the path referenced by `DATABASE_URL` instead.
- Some endpoint tests and JSON fixtures still reference routes or behaviors that are stale, permissive, or destructive, such as `/admin/logs` and `/admin/wipe-abgaben`.
- Read tests before changing behavior and do not assume they perfectly describe the current product surface.
- **`#admin-report-panel .card[hx-get]` traf den MikroTik-Streifen, nicht ein
  Kärtchen** (#163). Der Streifen `#admin-tik-panel` ist ebenfalls ein
  `.card[hx-get]` und steht im Panel **vor** den Kärtchen; der Helper
  `openFirstIpDetail` öffnete deshalb den Streifen statt eines Kärtchens,
  und der Test prüfte nicht, was sein Name behauptete. Selektoren für
  Kärtchen grenzen auf `[hx-get^="/admin/ip-detail"]` ein oder nehmen die
  stabile ID `#student-card-<slug>` (aus `lib/slug.ts`).
- If shutdown handling changes, remember that closing the SQLite handle alone is not enough; the `Deno.serve` server must also be stopped or the process will keep running after SIGINT.
- Local developer activity mutates `uploadthing.db`, so forensic endpoint tests that depend on localhost state become flaky unless they explicitly clear and reseed `127.0.0.1` through shared fixtures first.

## External Dependency Risks

- `drizzle-kit` must never become a runtime dependency: it carries esbuild
  binaries and is only used on the development machine. Never add it to an
  import chain that the app (or `deno task start`) loads. See
  `docs/ai/OPERATIONS.md`.
- `drizzle-kit` only resolves `drizzle-orm` when Deno materializes
  `node_modules`; that is why `deno task db:generate` passes
  `--node-modules-dir=auto`. Without it the CLI prints
  "Please install latest version of drizzle-orm" and exits. The resulting
  `node_modules/` is gitignored and belongs to the kit only.
- LDAP access can be slow or unavailable; the client is built per attempt with a timeout (`LDAP_REQUEST_TIMEOUT_MS`) and exactly one retry on transport errors (#162) — there is no background reconnect loop anymore.
- Do not start LDAP connections at module import time; eager startup causes unrelated tests to leak timers, reads, and TLS handshakes.
- **A server-side LDAP answer is not an outage.** On 2026-10-31 a single request hit `0000208D … problem 2001 (NO_OBJECT), best match of 'DC=htl-wien5,DC=schule'` — the AD answering "this base does not exist for me", not a network failure — and the same queries worked milliseconds later. Before debugging the network, read the message: a result code (`0x20`, `NO_OBJECT`, `referral`) names a server answer. The lesson stands even though the code changed in #162: a server answer is still never an outage, it only gets a different message now.
- **Was #162 geändert hat (nicht zurückdrehen):** `repo/ldapuser.ts` wirft typisierte Fehler — `LdapServerResponseError` (`kind: "server"`, numerischer `code` aus ldapts' `ResultCodeError`, z. B. 32 = `NO_OBJECT`) und `LdapTransportError` (`kind: "transport"`). Der Client wird mit Frist aufgebaut (`LDAP_REQUEST_TIMEOUT_MS = 5000` je Verbindungsschritt), und `retryOnceOnTransportError()` erlaubt **genau einen** Neuversuch — nur bei Transportfehlern, nie bei einer Server-Antwort. Die frühere Endlosschleife (`while (true)` mit `ldap_retry_wait_seconds`) ist weg; wer sie zurückbringt, hängt den Request wieder minutenlang an ein antwortendes, aber ablehnendes Verzeichnis.
- **Die Meldung entscheidet über den nächsten Schritt:** `service/ldapuser.searchFailureMessage()` sagt bei Server-Antworten „am Server gescheitert (LDAP-Code 0x…)" und nur bei Transportfehlern „nicht erreichbar". Wer pauschal „nicht erreichbar" schreibt, schickt den nächsten Debugger in die falsche Richtung.
- Die Suche ist seit #162 testbar ohne Verzeichnis: `searchLoginCandidates(term, searcher)` nimmt einen `LdapUserSearcher` (analog zu `TikFetcher`); `service/ldapuser_test.ts` und `repo/ldapuser_test.ts` decken Server-Antwort, Transportfehler und den einen Neuversuch ab. `GET /ldap?q=Graf` in `test/endpoints_test.ts` redet weiter mit der echten Schule — dieser Test darf keinen Fehlerzweig erzwingen.

## OPNsense 26.7: Migration Assistant und der Legacy-Block

- OPNsense 26.7 hält Firewall-Regeln an zwei Stellen: den **alten**
  `<filter><rule>`-Block und den **neuen** Store unter
  `<OPNsense><Firewall>`. Die API, das GUI und `pf` lesen den neuen Store.
- `Firewall → Migration → Migration assistant` ist **kein Konverter**:
  `countRules`, `downloadRules` (CSV) und `flush`. Die eigentliche Übernahme
  passiert beim Upgrade automatisch. Regeln, die als „migriert" erscheinen
  (`ref: ui/firewall/migration`, `legacy: true`), sind **Verweise auf den
  Legacy-Block** — `flush` löscht deren Quelle und damit die Regeln selbst.
- **2026-10-30 so passiert:** Nach dem Flush fehlten fünf Regeln, darunter
  „Default allow LAN to any rule" → im Prüfungsnetz war kein Internet mehr
  über die Sense, und DNS-Anfragen des Dell an `192.168.21.1:53` liefen ins
  Leere. Wiederhergestellt aus dem vorher exportierten CSV
  (`appliance/legacy-rules-2026-10-30.csv`), Reihenfolge und `doku`-Position
  manuell geprüft.
- **Lehre:** Vor `flush` immer `downloadRules` (CSV) ziehen **und** prüfen,
  ob die im neuen Store sichtbaren Regeln nach dem Flush noch existieren.
  Danach `pfctl -sr` gegen die erwartete Regelzahl stellen und einen
  Konnektivitätstest über die Sense machen, nicht nur die GUI aufrufen.
- Kategorien überleben den Flush nicht mit ihren Zuordnungen. Regeln
  bekommen Kategorien per `setRule` **nur mit der Kategorie-UUID**
  (`/api/firewall/category/searchItem` liefert sie); der Name wird mit
  „Related category not found" abgelehnt.
- **`setRule` mit Teil-Payload ist nicht harmlos.** Ein Aufruf mit nur
  `{"rule":{"categories":"<uuid>"}}` lieferte `saved`, und die API meldete
  für die Sperrregel anschließend kurzzeitig `enabled=1`, obwohl in der
  `config.xml` `<enabled>0</enabled>` stand. Nach **jedem** `setRule`
  den Zustand erneut über `searchRule` lesen und mit `pfctl -sr`
  gegenprüfen, dass keine `reject`-Regel aktiv ist — sonst sperrt ein
  Kategorien-Setzen im Zweifel das Netz.

## Firewall-API (Exam-Sperre)

- Die Sperre läuft ausschließlich über die OPNsense-API. Kein `exammode.sh`,
  kein `sudo`, kein Schreiben in `/conf/config.xml`.
- `GET /api/firewall/filter/getRule/{uuid}` ist auf der Sense (26.7) **nicht**
  die Lesequelle: der Aufruf antwortet mit `[]`, egal ob die UUID existiert.
  Zustand und UUID kommen aus `POST /api/firewall/filter/searchRule`; dort
  stehen `uuid` (32 Hex) und bei modernen Regeln zusätzlich
  `@attributes.uuid` (gestrichelt). Immer normalisiert vergleichen.
- `toggleRule` ist ein **Toggle**, kein Setzen. Erst lesen, nur bei
  Abweichung schalten, `apply` rufen und den Zustand anschließend erneut
  lesen — sonst läuft ein Toggle auf eine falsche UUID still ins Leere.
- `POST /api/exammode` antwortet bei API-Fehlern mit dem neu gerenderten
  Panel (HTTP 200), nicht mit einem Fehlertext: Der Fehler gehört in das
  nicht wegklickbare Modal, der Schalter muss den echten Zustand zeigen.
  Nur „nicht konfiguriert" bleibt ein 400-Text.
- TLS gegen die Sense: Das GUI-Zertifikat ist `CN=sense.internal` mit SAN
  `DNS:sense.internal, IP:192.168.21.1`, signiert von der internen CA
  „uploadthing internal CA". Der CA-PEM liegt auf dem Dell
  (`~/certs/sense-ca.pem`) und wird Deno über `DENO_CERT` bekannt gemacht —
  keine Abschaltung der Prüfung, kein `--unsafely-ignore-certificate-errors`.
  `OPNSENSE_API_URL=https://sense.internal` (seit 2026-10-30 Port 443, kein
  `:8443` mehr). `Deno.createHttpClient` kennt in Deno 2.9 keine Option zum
  Abschalten der Prüfung (wird still ignoriert).
- Startfehler der Firewall beenden den Prozess **nicht** mehr. Wer
  `Deno.exit(1)` zurückbringt, macht die App auf jedem Host ohne
  API-Zugang unstartbar.
- Die Werte aus `~/sense.internal_root_apikey.txt` gehören nur in die
  Produktions-`.env` — nie ins Repo, nie in eine Testfixture, nie ins Log.
- Tests injizieren `fetch` (`test/helpers/opnsense_fixture.ts`); kein Test
  darf die echte Sense schalten.
- Since #131, startup releases the internet (exam mode off) instead of blocking it; without API credentials only the examstate reset runs. Startup examstate reset is not tied to the configuration.
- The examstate singleton persists across test runs; use `clearExamState()` (and `seedExamState()` for running/paused scenarios) from `test/helpers/forensics_fixture.ts` or tests will see leftovers from earlier runs.
- Die Anmelde-Freigabe (#161) liegt im Prozessspeicher. Ein Neustart setzt sie auf gesperrt zurück — und setzt über `resetExamStateOnStartup()` zugleich den Exam-Zustand auf `stopped`, sodass danach ohnehin keine Anmeldesperre mehr greift. Wer den Exam-Zustand je über einen Neustart retten will, muss diese beiden Dinge zusammen entscheiden (dann braucht die Freigabe ein Feld in `examstate` samt Migration).
- Tests, die den Schalter prüfen, müssen ihn über `resetStudentRegistrationAllowed()` zurücksetzen: `clearExamState()` allein löscht nur die Datenbankzeile, nicht das Flag.
- Der Countdown gehört seit #161 `static/events.js`, nicht mehr Alpine: der Server rendert `data-ends-at-ms` und `data-paused` an `#exam-countdown`, der Client rechnet mit dem Offset aus `server_now_ms` (Serveruhr minus Browseruhr) des letzten SSE-Frames — eine falsch gehende Browseruhr verschiebt die Anzeige nicht, und nach Pause/Fortsetzen/Zusatzzeit synchronisiert der nächste Frame. Kleine Abweichungen unter 1,5 s (`COUNTDOWN_RESYNC_MS`) überschreiben den Endzeitpunkt bewusst nicht, sonst springt die Anzeige bei jedem Verbinden um bis zu eine Sekunde. Wer den Countdown wieder auf `Date.now()` oder Alpine umstellt, baut genau diesen Fehler zurück.
- Browser-visible flows may also depend on local directories such as `ABGABEN_DIR` and `UNTERLAGEN_DIR` existing and being readable.

## Prüfungssperre über Anti-Lockout und INFRA (#166)

- **Symptom:** Im Prüfungsnetz antwortet kein DNS mehr —
  `dig @192.168.21.1 …` meldet `connection refused`, die App auf
  `192.168.21.2` kann `sense.internal` nicht mehr auflösen, Clients
  erklären „kein Internet". Unbound selbst ist gesund (`configctl unbound
  status`, `sockstat | grep :53`, Antworten auf `127.0.0.1`).
- **Ursache:** Die Sperrregel `doku` (`action=reject`, `lan` → `!DOKU`)
  stand mit `sequence 100` **vor** „LAN → (self)" und „LAN → INFRA".
  Damit fiel auch Port 53 an die Sense unter `reject` — das RST bzw.
  ICMP-unreachable ist genau das „connection refused" von `dig`.
  SSH und GUI liefen weiter, weil die automatische Anti-Lockout-Regel
  (Port 22/443 → `(self)`) noch davor liegt.
- **Lehre:** Eine Examenssperre gehört **unter** alle Regeln, die das
  Netz am Leben halten: DNS/GUI/SSH an die Firewall selbst und der
  `INFRA`-Alias (Connectivity-Checks, NTP). Sonst halten Windows und
  Android das WLAN für offline und wechseln weg. Verbindliche Reihenfolge
  in `OPERATIONS.md`, Abschnitt „Regel-Reihenfolge".
- **Diagnose in zwei Befehlen** (auf der Sense):
  `pfctl -sr | nl -ba` zeigt die Reihenfolge, und im Filterlog steht die
  Regel-UUID im Feld 5, Quelle/Ziel/Port in 19/20/22:
  `tail -3000 /var/log/filter/latest.log | grep match,block`.
  Ein `block return` erzeugt RST — Timeouts deuten dagegen auf `block drop`.
- **API-Fallen:** `setRule/{uuid}` verlangt den Body unter dem Feld
  `rule` (`{"rule":{"sequence":"550"}}`) — ein flaches Objekt oder das
  komplette `getRule`-Ergebnis scheitert mit `{"result":"failed"}`.
  Der App-API-Key hat nur `page-filter-api`: Alias-Endpunkte antworten
  `403`. Alias-Inhalte also über das GUI ändern oder in
  `/conf/config.xml` editieren und `/usr/local/etc/rc.filter_configure
  restart` laufen lassen (vorher `cp /conf/config.xml /tmp/…`).

## Cookie Presence Semantics

- Do not treat a valid session cookie hit as a new `registrations` event.
- **Seit #163 ist die Registrierung selbst eine Präsenzaussage.**
  `service/user.register()` schreibt `registrations` **und**
  `cookiepresents` mit demselben `at`. `cookiepresents` ist damit die
  **alleinige** Attributionsquelle für Karte, Gruppe und Sortierung;
  `registrations` bleibt der Audit-Verlauf der ausdrücklichen Anmeldung.
  Wer die Anmeldung nur in `registrations` schreibt, lässt die Karte bis
  zum nächsten Cookie-Request auf der alten Identität stehen.
- **Der Login-Request selbst gehört noch dem alten Cookie-Inhaber.** Die
  Session-Middleware schreibt Presence vor dem Handler, und der Browser
  sendet beim Anmelde-POST das bisherige Cookie — die Presence-Zeile dieses
  Requests gilt also dem **alten** Benutzer. Die Präsenz der neuen Identität
  kommt ausschließlich aus `register()` mit demselben `at`. Wer im
  Login-Pfad „aufräumt" und die Presence dort der neuen Identität
  zuschreibt, attributiert den Wechsel doppelt und verliert den alten
  Stand.
- **Jede neue Präsenz eines Schülers ist ein Ereignis (#164).**
  `recordPresence()` liefert `{inserted, identityChanged}`; die 30-s-Dedupe
  setzt beides auf `false`. Publiziert wird `cards` bei `inserted` —
  **außer** für Lehrpersonen (deren eigener Panel-Request schreibt selbst
  eine Zeile; sonst rendert das Panel sich im 30-s-Takt selbst neu) und
  **außer** für die Presence-Zeile von `POST /upload` (die Abgabe meldet
  sich über `card-<slug>`). Wer wieder auf `identityChanged` zurückgeht,
  baut den Fehler aus #164 zurück: eine Schülerin, die am Vortag schon auf
  derselben IP war, erscheint dann auf dem offenen Panel weiter als
  „Unbekannt".
- **WLAN-Dropouts sperren die Abgabe nicht mehr (#166).** `canResubmit()`
  ist entfernt; `routes/upload.ts` berechnet nur noch
  `service.abgaben.examPresence(userId, ip, started_at)` und hängt
  `-DROPOUTS-n` / `-IP-CHANGE` an den Dateinamen. Wer hier wieder eine
  Sperre einbaut, trifft legitime Schüler bei einem Netzaussetzer. Das
  Warnband (`#abgabe-dropouts`) ist ein eigenes Fragment, weil ein
  Panel-Swap die gewählte Datei verlieren würde; aktualisiert wird es über
  `DROPOUTS_CHANNEL` nur bei offenem Examen.
- **`examPresence()` zählt ab der ersten Sichtung, nicht ab dem
  Exam-Start.** Sonst bekäme ein Spätankömmling die Minuten vor seinem
  ersten Erscheinen als Dropout angelastet. Die IP-Menge kommt aus
  Präsenzzeilen, Registrierungen und Abgaben seit dem Exam-Start, damit
  die Lücke nach einem DHCP-Wechsel nicht verschwindet.
- Current attribution for the admin forensics page comes from `cookiepresents`, while `registrations` remains a history of explicit registration actions.
- Runtime code should no longer depend on `forensic_registrations`; the table no longer exists in the schema, and `cookiepresents` carries the presence.
- Do not show known-IP card counts from total `ipfact` rows for an IP; the card count must come from the selected time window, currently `seen_at_desc.length`.
- Admin forensics timestamps on the IP cards use a fixed 15-hour cutoff via `localAdminIpString`, not the generic `TODAY_HOURS_CUTOFF` value.
- The admin anomaly panel belongs between the time selector and the known-IP report; if anomalies exist it should default to a collapsed Bootstrap accordion with warning styling in the header, and if none exist it should render the German-only empty state `Es gibt keine Anomalien.`.
- The Admin page now includes a database cleanup control that deletes rows older than one year from `cookiepresents`, `registrations`, `ipfact`, `tikscan`, and `abgaben`; it is intentionally fixed-duration and not runtime-configurable (`cleanupDatabaseOlderThanOneYear`).
- The anomaly panel must not be gated only by `anomalies.by_ip.length`; user-only anomalies are valid and the UI should treat `anomalies.by_user.length` as sufficient to render the panel.
- Registration-only multi-IP anomalies are expected on `/admin/students`; do not restrict anomaly detection to IPs that also have cookie presence in the selected range.
- The deterministic localhost forensic fixture helpers now live in `test/helpers/forensics_fixture.ts`; prefer named scenario setup there over ad-hoc SQL cleanup embedded directly in each test.
- HTMX network failures such as connection refused, DNS errors, and timeouts surface through `htmx:sendError` / `htmx:timeout`, not `htmx:responseError`, so toast handling in `templates/index.hbs` must listen to both paths.
- When using `gh issue comment` or `gh issue close --comment` from the shell, use a heredoc or `--body-file`/careful quoting; unescaped backticks in inline shell strings trigger command substitution and produce noisy but harmless shell errors.
- **`sqlite3` in Skripten immer mit `-noheader` aufrufen.** Diese Installation hat `headers` per `~/.sqliterc` an; `status=$(sqlite3 db "SELECT status FROM examstate;")` liefert dann `status\nrunning`. Ein Automatik-Job hielt das für „nicht running" und startete `uploadthing` während eines laufenden Examens neu — der Start setzt `examstate` auf `stopped` und löst die Sperre. Wer aus Skripten Zustände liest, vergleicht entweder gegen die Ausgabe **ohne** Kopfzeile oder prüft den Exit-/Zustand über die App, nicht über rohe CLI-Ausgabe.
- **`set -v` + `source .env` schreibt Geheimnisse ins Log.** `scripts/test-with-server.sh` lief mit `set -veuo pipefail` und `source .env`; der Verbose-Modus protokolliert auch die Zeilen der gesourcten Datei. Dadurch standen der OPNsense-Root-Key, `SERVICE_PW` und `TIK_PASSWORD` im Klartext in `/tmp/146-*.log` (600, aber trotzdem außerhalb jeder Kontrolle). Seit #168 wird um das Sourcing `set +v` gesetzt, die Werte werden mit `set -a` exportiert und aus `~/.config/uploadthing/test.env` (600) gelesen; eine `.env` im Repo-Verzeichnis gibt es nicht mehr. **Beim Debuggen von Skripten mit Geheimnissen nie `bash -x`/`set -x` auf das Sourcing ansetzen.**
- When validating admin forensics performance work, run `EXPLAIN QUERY PLAN` against the real local `uploadthing.db`, not only against assumptions from the schema. The useful verification commands in this cycle checked these exact query families: `SELECT DISTINCT ip FROM ipfact WHERE seen BETWEEN ...`, `SELECT seen FROM ipfact WHERE ip = ? AND seen BETWEEN ... ORDER BY seen DESC`, latest-by-IP lookups for `cookiepresents` and `registrations`, latest-by-user lookup for `registrations`, user/range queries for `abgaben`, and the range aggregation reads introduced for `service/ipadmin.ts`.
- The range-based admin aggregation originally used `ORDER BY ip ASC, at/seen DESC`, but `EXPLAIN QUERY PLAN` showed temp b-tree sorting on those shapes; the final implementation removes unnecessary global ordering from `cookiepresents`, `registrations`, and `abgaben` range reads, changes `ipfact` range reads to `ORDER BY seen DESC`, and sorts each per-IP bucket in memory inside `service/ipadmin.ts`.

## Theme Asset Workflow

- Do not edit `/static/theme.css` when switching visual themes; it is meant to stay a direct copy from `color-tool`.
- Do not use the old generated variable-only `static/bootstrap.css`; uploadthing needs the full Bootstrap stylesheet or the Bootstrap component classes render almost unstyled.
- Uploadthing-specific adaptation belongs in `/static/ui-shell.css`.
- The installed theme background images must use the generic filenames `/static/img/bg-light.jpg` and `/static/img/bg-dark.jpg`.
- The light/dark toggle must not swap CSS files at runtime; only the background image and `data-bs-theme` mode should change.
- The admin theme selector must do a normal full-page POST/response cycle, not an HTMX partial swap, because applying a new theme needs the page head to re-render with the new asset-version query string.
- Only offer theme directories that contain all three required files: `theme.css`, `bg-light.jpg`, and `bg-dark.jpg`.
- Do not reintroduce the old local CSS stack unless there is a deliberate architectural reason; the goal is to stay close to Bootstrap plus the color-tool files.
- Avoid defining app-owned palette variables in `/static/ui-shell.css`; use Bootstrap/color-tool variables directly so the imported theme continues to control color and contrast.
- Bootstrap-aware theming depends on Bootstrap-aware markup; generic glass wrappers alone do not pick up the intended component styling from `bootstrap-overrides.css`.

## Bootstrap Utility Specificity

- Bootstrap 5 utility classes like `p-2`, `m-3`, etc. use `!important`, so they silently override any custom CSS rule targeting the same property on the same element.
- Do not combine Bootstrap shorthand padding/margin utilities with axis-specific custom properties on `#main-wrapper` or similar layout elements; prefer axis-specific utilities (`px-2 pb-2`) and let `ui-shell.css` own the remaining axis.
- When debugging unexpected spacing, check for Bootstrap utility `!important` overrides first.
- Flex rows with fixed-size avatar/badge elements need an explicit flexible text region or content-driven card width; otherwise non-shrinking items can push trailing badges outside the card.
- Renaming template IDs is easy to miss because HTMX targets/includes, JS selectors in `templates/index.hbs`, and shell CSS selectors can all depend on them; always grep for `#old-id` before changing a one-off element ID.

## Generated Artifacts

- `drizzle/meta/` (journal + snapshots) and `drizzle/*.sql` are versioned in
  the repo — they are the schema history. Do not delete or regenerate them;
  a new migration is added, an applied one never changes.
- `__drizzle_migrations` is the only schema state the app trusts. A stale
  `_prisma_migrations` table may still exist in old databases; nothing reads
  it, and it is not evidence about the current schema.
- Do not reintroduce legacy agent scaffold artifacts such as `.openclaw/`, `memory/`, `SOUL.md`, `USER.md`, `IDENTITY.md`, `HEARTBEAT.md`, or `TOOLS.md`; durable project knowledge belongs in `docs/ai/` instead.

## Download Filename Truncation

- Der Download-Dateiname der Abgaben wird aus `new Date().toISOString()`
  gebaut und dann `slice(0, 16)` genommen (`routes/admin.ts`, um Zeile
  422): `2026-04-29_09-37`. Ein `slice(0, 15)` schneidet die letzte Ziffer
  der Minute ab (`09-3`) — 2026-10-30 behoben, der Test deckt es ab.
- Lehre: bei Zeitstempeln im Dateinamen die **Länge des gewünschten
  Formats** ausrechnen, nicht raten; `toISOString()` liefert
  `YYYY-MM-DDTHH:MM:SS.sssZ`, der Teil bis zur Minute sind 16 Zeichen.

## Test Isolation Pitfall

- The test suite runs against the real `uploadthing.db`, not an isolated test database.
- If a developer is logged in locally (e.g., via `localhost:8000`), their session data and registrations remain in the database and can cause flaky test failures, especially for anomaly detection tests.
- When running `deno task test`, ensure you have no active local sessions or registrations that could interfere with test assertions.
- The test user "grafg@spengergasse.at" is hardcoded in endpoint tests; do not use this email for local development sessions.

## HTMX Attribute Inheritance Traps

- `hx-select` inherits from parent elements down to children. A child's HTMX request will filter its response through a parent's `hx-select`, even if the selector is meaningless for the child's endpoint. This caused the IP detail modal to be empty because `hx-select="#admin-report-panel > *"` on the section filtered the `/admin/ip-detail` response to nothing.
- `hx-disinherit` must be placed on an ANCESTOR of the elements that should not inherit, not on the elements themselves. HTMX's `getAttributeValueWithDisinheritance` has a guard `initialElement !== ancestor` that skips the disinherit check on the starting element. Placing `hx-disinherit` on the card itself is silently ignored; place it on the parent `<div.row>` or `<div.col>` wrapper instead.
- `hx-on:` with camelCase event names (e.g., `hx-on::afterSwap`) breaks because HTML attribute names are case-insensitive and get lowercased by the browser to `hx-on::afterswap`. HTMX tries to match against the dispatched event (`htmx:afterSwap`) and fails. Always use kebab-case event names: `hx-on:htmx:after-swap`.
- `htmx:afterSwap` fires on the swap TARGET elements (the content being swapped in), NOT on the requesting element. The event bubbles up from the target, so a listener on the card element (which is not an ancestor of the target) will never receive it. For per-request handling, use `htmx:afterRequest` (fires on the requesting element) or listen on `document` with a target-ID check.

## Bootstrap JS Missing

- The project had `bootstrap.css` (CSS only) but never loaded Bootstrap's JavaScript. `bootstrap.Modal`, `bootstrap.Tooltip`, etc. were all `undefined`. Bootstrap modals, tooltips, and `data-bs-*` dismiss attributes require loading `bootstrap.bundle.js`.
- All external libraries in `static/` must be non-minified for auditability and debugging. Use symlinks from the generic name to the versioned name (e.g., `htmx.js` → `htmx-2.0.10.js`).

## Missed Count After Submission

- The `missed_count` calculation in `service/ipadmin.ts` previously counted ongoing absence after the last scan, even if the student had already submitted their work and left. A student who leaves after submitting should not be penalized; scans after their most recent submission are excluded from `missed_count`.

## App-Start beendet den Prozess bei Firewall-Fehler (behoben in #142)

- `runExamModeOnStartup()` rief früher `setInternetActive(true)` und machte
  `Deno.exit(1)`, wenn das Kommando scheiterte. Solange `EXAMMODE_COMMAND` auf
  `/usr/local/sbin/exammode.sh` zeigte, startete die App **nur auf der Sense** —
  auf jedem anderen Host brach sie beim Boot ab.
- Seit #142 gilt das Gegenteil: ein fehlgeschlagener API-Aufruf wird geloggt,
  die App startet weiter, und das Panel zeigt den echten Firewall-Zustand.
  Diese Gutmütigkeit nicht zurückdrehen.

## MikroTik-Scanner scheiterte still

- Der OPNsense-Cronjob rief `/root/bin/scan.py` (Symlink auf `scan-tik.py`).
  Nach einer Kopie mit Modus `644` und ohne die referenzierte Passwortdatei
  schlug er **jede Minute** fehl („Permission denied"), ohne dass es jemandem
  auffiel — `ipfact` lief sieben Tage leer.
- Lehre: externe Datenerfassung braucht einen sichtbaren Frische-Indikator im
  Admin-Panel, nicht nur ein Logfile. Umsetzung in #145.

## Drizzle-Migrationen

- `drizzle-kit` läuft **nur auf dem Entwicklungsrechner** (`deno task
  db:generate`). Auf der Appliance gibt es kein Node und kein esbuild; dort
  migriert `lib/migrate.ts` über `@db/sqlite`.
- Die Baseline `drizzle/0000_baseline.sql` ist absichtlich idempotent
  (`IF NOT EXISTS`). Sie wird auf einer bestehenden Datenbank **nicht
  ausgeführt**, wenn alle Objekte vorhanden sind — der Runner verbucht sie
  nur in `__drizzle_migrations`. Fehlt etwas, führt er sie aus und gleicht
  die Datenbank an. Wer die `IF NOT EXISTS`-Guards entfernt, macht den Start
  auf jeder bestehenden Installation kaputt.
- Das Journalformat muss Drizzles Format bleiben (`hash` = SHA-256 über den
  rohen Dateiinhalt, `created_at` = Journal-`when` in ms, Tabelle
  `__drizzle_migrations` mit `id SERIAL PRIMARY KEY`). Weicht der Runner ab,
  sieht `drizzle-kit migrate` auf dem Entwicklungsrechner einen anderen
  Stand als die Appliance.
- `@db/sqlite` schneidet INTEGER-Werte über 2^31 **beim Lesen** auf int32 ab
  (`1793390210849` kommt als `-1906118879` zurück). Gespeichert wird korrekt,
  aber der Runner vergleicht deshalb nur Hashes und liest `created_at` nie
  für Logik. Wer migrierte Zeitstempel prüfen will, nimmt
  `CAST(created_at AS TEXT)`.
- Kennt die Datenbank eine Migration, die der Programmstand nicht hat,
  verweigert der Start mit deutscher Meldung. Das ist Absicht: kein halb
  migriertes Schema, kein automatisches Zurück. Rollback ist das Backup
  (#148).
- Nach der Baseline (Stand 2026-10-30) nutzen die vier Forensik-Hot-Queries
  ihre Composite-Indizes — geprüft mit `EXPLAIN QUERY PLAN` auf einer Kopie
  der Produktionsdatenbank:
  - `cookiepresents` `WHERE ip = ? AND at BETWEEN ? AND ? ORDER BY at DESC`
    → `SEARCH cookiepresents USING INDEX cookiepresents_ip_at_idx`
  - `registrations` dito → `USING INDEX registrations_ip_at_idx`
  - `abgaben` dito → `USING INDEX abgaben_ip_at_idx`
  - `ipfact` `SELECT DISTINCT ip … WHERE seen BETWEEN ? AND ?`
    → `USING COVERING INDEX ipfact_seen_ip_idx` (+ temporärer B-tree für
    DISTINCT, wie vorher)

## MikroTik-Polling (seit #145)

- **Firmware-Lock RB951Ui-2HnD:** RouterOS/wireless/RouterBOOT stehen auf
  **7.23.8 (long-term)** und dürfen auf diesem Board nicht höher
  (#180). 7.24.5 macht das AR9300-Radio flaky (Radio startet nach
  Reboot manchmal nicht — das war die „Clients fliegen raus"-Instabilität
  seit Ende Oktober), 7.24.6/7.24.7/7.25.2 starten das Radio gar nicht.
  Prozedur und Matrix: `appliance/Mikrotik/commands.md`.
- **Downgrade-Falle:** ältere npks werden bei einem *normalen* Reboot
  verworfen, nicht installiert. Der Downgrade braucht die npks auf der
  Box **und** den Befehl `/system package downgrade` im selben Zug.
- **SSH-Hostkey-Wechsel** nach Versionssprüngen ist RouterOS-Verhalten
  ("insecure RSA public exponent"), kein MITM — Fingerprint gegen die
  `ssh,critical`-Logzeile prüfen, dann `ssh-keygen -R`.
- Die IP-/MAC-Erfassung läuft im App-Prozess (`service/tik.ts`), nicht
  mehr über einen HTTP-Endpunkt. `POST /activeips`, `ACTIVEIPS_ALLOWED_IPS`
  und der OPNsense-Cronjob sind Geschichte — wer sie wieder einführt,
  baut einen toten, ungeschützten Meldeweg.
- Der Tik wird **nur gelesen**. Der User ist read-only; im Code darf kein
  `/rest/.../set`, `reboot` oder ähnlicher Schreibpfad auftauchen.
  `TIK_PASSWORD` steht ausschließlich in der `.env` und nie in Logs,
  Fehlermeldungen, Fixtures oder Commit-Messages.
- `TIK_URL`, `TIK_USER` und `TIK_PASSWORD` sind gemeinsam oder gar nicht
  gesetzt. Eine halbe Konfiguration ist ein Startfehler, keine stille
  Abschaltung.
- Fehler und Leerlauf sind zwei Zustände: Der Poller merkt sich
  `last_success_at`, `last_attempt_at`, `last_count` und `last_error`;
  das Admin-Panel zeigt „nicht erreichbar" getrennt von „keine Clients
  verbunden". Ein Ausfall darf nie wie ein leeres WLAN aussehen.
- `ipfact.mac` ist nullable: ältere Zeilen und Clients ohne lesbare MAC
  bleiben gültig. Die MAC wird kleingeschrieben gespeichert; die
  MAC-Freigabe (#147) baut darauf auf, nicht auf einer zweiten Tabelle.
- Kein Test ruft den echten Tik auf: `fetch` wird injiziert, der Poller
  wird in Tests nicht gestartet, und `scripts/test-with-server.sh` setzt
  `TIK_*` leer, damit der Testserver nicht echte Clients in die Test-DB
  schreibt.
- Beim Shutdown wird zuerst der Poller gestoppt (`stop()` bricht den
  laufenden Abruf ab und wartet ihn ab), dann das SQLite-Handle
  geschlossen. Sonst schreibt ein spätes Poll-Ergebnis in eine bereits
  geschlossene Datenbank.

## Gitignorierte Live-Snapshots tragen Klartext-Secrets

- `appliance/current/` ist bis auf `config.redacted.xml` gitignored und
  sammelt rohe Kopien von der Appliance. In
  `appliance/current/root/examsense/bin/scan-tik.py` lag das Tik-Passwort
  im Klartext, ebenso in `appliance/current/config.xml` (unredigiert).
- Lehre: `git grep` findet diese Dateien **nicht** — wer Secrets sucht,
  muss zusätzlich `git status --ignored` bzw. ein `grep -r` über das
  Arbeitsverzeichnis laufen lassen. Snapshot-Verzeichnisse nie als
  „harmlos, weil ungetrackt" abtun, und Belegdateien nur redigiert
  übernehmen.
- **2026-10-30 nachgezogen:** `appliance/current/config.xml`, `usr/` und
  das alte `MANIFEST` sind gelöscht (der Klartext ist durch das
  gpg-Chiffrat aus #148 ersetzt).

## config.xml-Redaktion deckte API-Keys nicht ab

- `appliance/bin/redact-opnsense.sed` ersetzte nur `<password>` und
  `<prv>`. `<apikeys>` (OPNsense speichert dort `<key>|<hash>`) blieb
  stehen — und `appliance/current/config.redacted.xml` ist **getrackt**
  und das Repo ist **öffentlich**. Bis 2026-10-30 lagen damit die
  API-Key-Hälften (inklusive des Root-Keys) im Klartext im Repo.
- Die Filterliste deckt jetzt zusätzlich `<apikeys>`, `<ldap_bindpw>`,
  `<bindpw>`, `<pre-shared-key>` und `<community>` ab.
- **Lehre:** Ein Redaktionsfilter ist eine **Allowlist-Umkehrung**: jede
  neue Secret-Art in OPNsense (`config.xml`) muss dort eingetragen
  werden. Nach jedem neuen Snapshot `grep -E '\$2y\$|<apikeys>[A-Za-z0-9]'`
  laufen lassen, bevor committet wird.

## CSVListField will einen String, kein Array (OPNsense-API)

- `POST /api/auth/user/set/{uuid}` mit `{"user":{"priv":["page-filter-api"]}}`
  endet in `{"errorMessage":"Unexpected error, check log for details"}` —
  ohne PHP-Log, also nicht diagnostizierbar. Mit
  `{"user":{"priv":"page-filter-api"}}` (Komma-String) liefert derselbe
  Aufruf `saved`.
- Betroffen sind alle `CSVListField`-Felder der Modelle. Für
  Mehrfachwerte komma-separiert senden, nicht als JSON-Array.
- `POST /api/auth/user/add` verlangt `name` und `password`; ein
  mitgesendetes `priv`-Array lässt den ganzen Aufruf scheitern. Erst
  minimal anlegen, dann `set` mit dem Komma-String.

## Unbound beantwortet DNS, dnsmasq bedient nur DHCP

- `sockstat -4 -l | grep :53` zeigt ausschließlich `unbound`; dnsmasq
  lauscht auf `:67` (DHCP). Host-Einträge unter
  `/api/dnsmasq/settings/searchHost` sehen im GUI wie DNS aus, werden
  aber nicht aufgelöst — `tst.spengergasse.at` und `dell.internal`
  kommen aus `/api/unbound/settings/searchHostOverride`.
- Trotzdem sind die dnsmasq-Einträge nicht wirkungslos: ein Eintrag mit
  `hwaddr` ist eine **DHCP-Reservierung**. Der `dell`-Eintrag zeigte auf
  die WLAN-MAC des Dell und hätte bei WLAN-Betrieb `.2` ein zweites Mal
  vergeben — bei statischer Adresse auf dem gelben Interface ein
  Adresskonflikt. Seit 2026-10-30 trägt er die MAC des USB-Adapters
  (`7c:c2:c6:15:cb:a8`).

## Namenssuche „nicht erreichbar" ist meistens der Uplink (#176)

- Am 2026-11-17 scheiterte die Namenssuche von 09:04 bis 09:12 mit
  `connect ENETUNREACH 193.170.108.8:636`; der LDAP-Server lief die ganze
  Zeit. NetworkManager hatte um **09:04:43** beide USB-Netze per
  `user-requested` getrennt, das Prüfungsnetz (`enx7cc2c615cba8`,
  `192.168.21.2`) kam 09:05:38 zurück, das graue Kabel
  (`enx6c6e07176658`, Default-Route ins Schulnetz) erst **09:12:09** mit
  DHCP-Lease. Ohne Default-Route gibt es keinen Weg zu
  `193.170.108.8`.
- Prüfsequenz, bevor irgendwo LDAP gesucht wird:
  1. `ip route get 193.170.108.8` — muss über das graue Kabel gehen
     (`via 10.11.8.1`), nicht „Network is unreachable" melden.
  2. `nmcli -t -f NAME,DEVICE,STATE con show --active` — sind **beide**
     Kabel aktiv? Das gelbe Interface allein genügt nicht.
  3. `ping -c2 193.170.108.8`, dann `journalctl --user -u uploadthing`.
- `ENETUNREACH` ist kein Ausfall des Verzeichnisses. Seit #176 meldet die
  App „Der Server hat gerade keine Verbindung zum Schulnetz" und das
  Journal schreibt `LDAP: kein Weg zum Verzeichnis (ENETUNREACH)`.
  `ECONNRESET`/`ECONNREFUSED` bleiben bei „nicht erreichbar".
- Der Dell hat nur `192.168.21.1` als DNS (Sense); ohne die Sense ist auch
  die Namensauflösung weg. Ein Neustart des Dienstes ist bei diesem
  Befund **nicht** nötig — sobald die Route steht, verbindet der nächste
  Suchversuch.

## Netplan `match: {}` macht zwei USB-NICs zu einer „Identity“ (#181)

- **Symptom (2026-12-22):** Beide USB-Adapter sind da und haben
  unterschiedliche MACs, aber „beide haben die gleiche Identity“; eine
  GUI-Änderung an der einen wirkt auf die andere, und Aktivieren der
  zweiten trennt die erste (`reason 'new-activation'`). `enx7cc2c615cba8`
  bleibt ohne `192.168.21.2`, der Prüfungsserver ist nicht erreichbar.
- **Ursache:** `/etc/netplan/90-NM-9d38958f-….yaml` definierte die
  Verbindung `sense` (UUID `9d38958f-…`) unter einem veralteten
  Geräte-Schlüssel `enx9ca2f49a5a3d` mit `match: {}`. Das matcht jeden
  Ethernet-Port; die NM-Verbindung hatte weder `connection.interface-name`
  noch `802-3-ethernet.mac-address`. Beide Adapter teilten sich damit ein
  Profil. (GUI-Änderungen schreiben in diese Netplan-Dateien; NM legt
  `/run/NetworkManager/system-connections/netplan-*.nmconnection` daraus
  an.)
- **Fix:** Pro NIC ein eigenes Profil mit `match.name` / MAC-Bindung:
  `sense` → `enx7cc2c615cba8` (statisch `192.168.21.2/24`, kein
  Default-Gateway, DNS `192.168.21.1`, Routing-Domains `~internal`,
  `~spengergasse.at`) und `uplink` → `enx6c6e07176658` (DHCP,
  Default-Route, `ipv4.ignore-auto-dns yes`). Das stale Netplan-Schlüssel-
  Feld (`enx9ca2f49a5a3d`) ist kosmetisch; wirksam ist `match.name`.
- **Merken:** `nmcli connection modify` ändert ein bestehendes Profil nicht
  rückwirkend auf einer laufenden Aktivierung; danach
  `nmcli connection up <profil>` (nicht `device reapply`, das verweigert
  Änderungen an `connection.interface-name`/`ipv4.method`). `resolvectl
  dns`/`domain` prüfen: `sense` muss die Routing-Domains tragen, sonst
  gewinnt das WLAN-/Schulnetz-DNS und `tst.spengergasse.at` löst auf die
  öffentliche IP (`192.189.51.57`) statt `192.168.21.2` auf.
- Die Sense ist ein VirtualBox-Gast auf dem Dell und läuft nur bei Bedarf:
  vor dem Test `VBoxManage list runningvms`; starten mit `VBoxManage
  startvm sense-zvol-georg --type headless` (bridged an beide USB-NICs,
  Slots 1/2). `192.168.21.1` beantwortet kein ICMP, aber HTTPS 443.

## `.section-heading` ist nur in einem Theme gestylt

- Die Templates benutzen `class="section-heading text-uppercase"` als
  Abschnittsüberschrift, aber die Klasse ist ausschließlich in
  `static/leisure-pink-theme.css` definiert. In allen anderen Themes ist
  sie wirkungslos — das Element erbt einfach die `h4`/`h5`-Standardgröße.
- Neue Layouts deshalb auf Bootstrap-Utilities (`h6 text-uppercase
  text-body-secondary`) stützen, nicht auf `.section-heading`. Wer die
  Klasse mit Bedeutung füllt, muss sie in `theme.css`/`ui-shell.css`
  global definieren, nicht in einem einzelnen Theme.

## Serverseitig gerenderte Panels veralten (#160, seit #161 per Push)

- Ein Panel, das `exam_open` beim Rendern einmal auswertet, bleibt stehen,
  bis es neu geholt wird. Seit #161 holt es sich nicht mehr bei Hover und
  Klick, sondern wenn `static/events.js` einen Zustandswechsel sieht:
  `GET /abgabe-panel` (Fragment, nur `buildPanel`) für die Abgabe-Karte,
  `GET /api/exammode` für das Admin-Panel. Ein Timer ist dafür der falsche
  Weg; ein Hover-Trigger war es auch.
- **Einen Trigger nur in den Zustand legen, in dem er gelten darf:** bei
  offenem Formular würde ein Panel-Swap die im `<input type="file">`
  gewählte Datei verwerfen — der Client tauscht deshalb nur, wenn `open`
  sich ändert (`syncPanel()`), und niemals während eines laufenden Uploads
  (`uploadInFlight`/`pendingClose`).
- **Der Zustand ist `open`, nicht `status`.** Ein abgelaufenes, noch nicht
  aufgeräumtes Examen meldet `running` mit `open: false`; wer `status`
  prüft, lässt das Formular stehen, obwohl der Server jeden Upload mit 403
  abweist.
- **Wer sein eigenes Ziel austauscht, braucht `throttle`**: der Swap
  ersetzt den Knoten unter dem Cursor, Chrome feuert auf den neuen Knoten
  ein `mouseenter` — ohne Drossel eine Request-Schleife. Seit #161 gibt es
  keinen solchen Trigger mehr; die Regel gilt für jede Wiedereinführung.
- **Jeder Panel-Swap braucht `Alpine.initTree`.** Der afterSwap-Handler in
  `index.hbs` initialisierte nur `#app-content`; nach einem Swap von
  `#abgabe-panel` blieb der Dateiname beim Platzhalter (der Countdown
  gehört seit #161 `static/events.js`, nicht mehr Alpine). Neue
  Swap-Ziele mit `x-data` dort ergänzen.
- `cursor-pointer` ist **keine** Bootstrap-5.3-Utility. Sie ist in
  `static/ui-shell.css` definiert; wer eine neue Cursor-Utility braucht,
  legt sie dort an, nicht als Inline-Style.

## `/admin/students` rastet den Zeitraum auf Schulstunden ein

- Ohne `starttime`-Query nimmt die Route `now - 90 min` und zieht den Wert
  auf den nächstkleineren Eintrag aus `config.spg_times`; `endtime` wird
  gleich `starttime` gesetzt. Läuft der Test vor der ersten Schulstunde
  (abends/nachts), liegt das Fenster dadurch **in der Zukunft** — eben
  geschriebene `ipfact`/`registrations`-Zeilen fallen heraus und
  Anomalie-Tests scheitern reproduzierbar.
- Tests, die auf geseedeten Zeitstempeln aufbauen, geben den Zeitraum
  deshalb explizit mit (`startdate`/`starttime`/`enddate`/`endtime`).

## Server-Sent Events (#161)

- **`Connection` und `Transfer-Encoding` sind über HTTP/2 verboten.** Der
  Dienst terminiert TLS selbst mit ALPN `h2`; `hono/streaming.streamSSE`
  setzt beide Header und bricht damit die Antwort — der Stream bleibt
  einfach leer. Deshalb baut `lib/sse.ts` den `Response` selbst und setzt
  nur `Content-Type` und `Cache-Control`. Der Fehler zeigt sich **nicht**
  im Test (der läuft über HTTP/1.1), sondern erst am echten `/events/exam`
  mit `curl --http2`; genau dieser eine Handgriff fehlt der Suite.
- **Shutdown mit offenen Streams hängt bis zum Watchdog.** Ein offener
  SSE-Request zählt als in-flight Request; `server.finished` löst erst auf,
  wenn der Stream zu ist. `closeAllStreams()` muss deshalb **vor** dem
  ersten `await` in `stopBackgroundWork` laufen (und
  `exam_watchdog.disarm()` daneben), sonst dauert jeder Neustart 20 s und
  endet im `stop-sigterm`-Timeout. `lib/sse_test.ts` prüft das mit einem
  echten Server auf Port 0.
- **`request.signal` allein reicht nicht.** Deno feuert das Abbruchsignal
  eines Server-Requests nicht zuverlässig in dem Moment, in dem der Client
  geht; bei erfolgreich beantworteten Anfragen kommt es erst am Ende der
  Antwort. `lib/sse.ts` schließt den Stream deshalb auch über
  `cancel()` des `ReadableStream` und über den fehlschlagenden
  `controller.enqueue` — und beim Shutdown über `closeAllStreams()`.
- **Die Anmelde-Freigabe ist prozesslokal** (`registrationAllowed` in
  `service/exam.ts`), nicht in der DB. Ein Neustart setzt sie zurück — was
  hier harmlos ist, weil `resetExamStateOnStartup()` das Examen ohnehin auf
  `stopped` setzt; die Freigabe reist auch nicht über den Stream, sondern
  wird beim Senden frisch gelesen (`registration_open`,
  `registration_since`).
- **`open` ist die Wahrheit, nicht `status`.** Ein abgelaufenes, noch nicht
  aufgeräumtes Examen steht kurz auf `status: "running"` mit `open: false`;
  der Watchdog setzt es Sekundenbruchteile später auf `stopped`. Clients
  und Tests entscheiden deshalb über `open`. Wer im Snapshot den lazy
  Abschluss (`getStatusView()`) statt `getStatusViewPassive()` aufruft,
  baut die Rückkopplung wieder ein: Publizieren → Snapshot → Abschluss →
  Publizieren.
- **Ein Neustart mitten im Examen hinterlässt einen Zustand, den niemand
  abschließt.** Der Start schreibt `stopped` und löst die Sperre
  (`service/admin.ts`, `resetExamStateOnStartup()`), der Watchdog ist
  entwaffnet. Wird der Zustand danach **von Hand** wieder auf `running`
  gesetzt (so am 2026-11-01 um 13:11 geschehen), gibt es keinen Lazy-Pfad
  mehr, der ihn nach Ablauf abschließt: am 15:39 stand `examstate` noch
  auf `running` (`started_at=10:52:43Z`, 5400 s → Fenster endete 13:22:43),
  die Regel `doku` war weiter `enabled=1`, und im Prüfungsnetz war das
  Internet gesperrt. **Merke:** Ein Neustart ist kein Reparaturweg für ein
  laufendes Examen; wer ihn braucht, muss anschließend selbst
  `finishExam()` auslösen (Stopp über das Panel) und die Sperre prüfen —
  oder auf #172 warten, das diesen Abschluss beim Start nachholt.
- **Ein Snapshot ist seiteneffektfrei und wird beim Senden gebaut.** Kein
  Event-Log, kein `id:`; nach einem Reconnect kommt derselbe Snapshot,
  nur frisch. Der Bus transportiert nur Ticks.
- **Admin-Aktivität nur über `noteAdminActivity(component)`** melden
  (1-s-Fenster, deduplizierte Komponenten; `cards` schluckt `card-*`
  desselben Fensters, #163). Presence publiziert bei jedem Insert, aber
  **rollenabhängig** (#164): `recordPresence()` liefert
  `{inserted, identityChanged}`, die 30-s-Dedupe setzt beides auf `false`.
  Die Session-Middleware meldet `cards` bei `inserted && !is_admin`; ohne
  die Rollen-Grenze rendert das Panel sich selbst neu (der Panel-Request
  schreibt eine Presence-Zeile), ohne die Pfad-Ausnahme für `POST /upload`
  wird „Eine Abgabe, ein Kärtchen" zum Vollrender. `/static/*` schreibt
  keine Presence.
- **Die Angaben-Karte ist ein eigenes Fragment (#164).** `GET
  /angaben-panel` liefert nur `#angaben-panel` (`templates/angaben.hbs`),
  und `static/events.js` tauscht bei `event: unterlagen` genau diese Karte
  per `outerHTML`. Ein Vollrender von `GET /` würde die gewählte Datei im
  Abgabe-Formular verlieren; der Endpunkt ist absichtlich auch ohne
  Sitzung erreichbar (die Karte steht auf der anonymen Startseite).
- **Ein Kärtchen-Fragment braucht `hx-disinherit` auf dem Grid-Wrapper**
  (#163). Die innere Karte trägt ihr eigenes `hx-get`/`hx-target`/
  `hx-trigger` für das IP-Detail-Modal und würde sonst `hx-select`,
  `hx-swap` und `hx-include` des Panels erben; die Attribute auf der
  inneren Karte bleiben unverändert, `hx-disinherit` steht eine Ebene
  darüber auf dem `<div class="col">`. Der Wrapper ist auch die Wurzel des
  Fragments, damit `hx-swap="outerHTML"` die Bootstrap-Spalte intakt lässt.
- **Der Scan-Delta liest über den Composite-Index.** `ipsAt()` und
  `ipsBetween()` (`repo/ipfact.ts`, #163) planen als
  `SEARCH ipfact USING COVERING INDEX ipfact_seen_ip_idx` (nur
  `ipsBetween` braucht einen temporären B-tree für `DISTINCT`) — geprüft
  mit `EXPLAIN QUERY PLAN` auf `uploadthing.db`. Wer die Abfragen ändert,
  prüft den Plan erneut.
- **`hx-trigger="sse:…"` ist ohne die Extension ein No-Op.** `static/htmx-ext-sse.js`
  (Symlink auf `htmx-ext-sse-2.2.4.js`) muss nach `htmx.js` und vor
  `static/events.js` geladen sein, `hx-ext="sse"` muss am `<body>` stehen.
  Fehlt eines davon, rendert die Forensik weiter — aber nichts zieht nach,
  und der Fehler sieht wie ein Serverproblem aus.
- **Der `sse-connect`-Besitzer muss den Swap überleben.** Die Extension
  merkt sich die Quelle in den internen Daten des Elements, das
  `sse-connect` trägt, und findet sie über `getClosestMatch` von den
  Kindern aus. Läge `sse-connect` auf `#admin-report-panel`, würde jeder
  Panel-Render die Verbindung schließen (`htmx:beforeCleanupElement`) und
  neu aufbauen. Es steht deshalb auf dem umschließenden Container in
  `templates/admin.hbs`. Kind-Listener werden beim Swap über
  `htmx:afterProcessNode` neu registriert — genau deshalb funktionieren
  frisch getauschte Kärtchen.
- **Der Freeze-Riegel entscheidet am anfragenden Element.** `htmx:beforeRequest`
  prüft `event.detail.elt`: nur `#admin-report-panel` selbst wird
  aufgehalten, Kärtchen (`sse:card-…`) laufen immer. Wer den Riegel wieder
  auf `elt.closest('#admin-report-panel')` umstellt, friert auch die
  Kärtchen ein und nimmt der Seite die Aktualisierung bei offenem Detail.
- **Die Freeze-Prüfung hat eine Wahrheit.** Die Selektoren (offene
  `details`, `#admin-anomaly-collapse.show`, `#ip-detail-modal.show`)
  stehen in `static/events.js`; `index.hbs` fragt sie über
  `window.__uploadthingAdminReportFrozen` ab. Zwei Kopien wären zwei
  Wahrheiten — und die eine (Modal) wurde beim ersten Umzug vergessen.
- **Der Client gibt nach drei Verbindungsfehlern ohne Frame auf.** Ein
  dauerhaftes 401/403 würde sonst alle drei Sekunden neu klopfen; der
  Reconnect selbst ist Sache von `EventSource`, ein eigener Timer dafür
  wäre ein zweiter Reconnect-Mechanismus. Beim Admin-Kanal reicht `close()`
  nicht: die Extension verbindet nach einem Fehler mit wachsendem Backoff
  selbst neu, deshalb entfernt `static/events.js` zusätzlich `sse-connect`
  vom Container (#163).
- **Listener getauschter Knoten leben bis zum nächsten Frame derselben
  Art.** Die Extension registriert `sse-swap`- und `hx-trigger="sse:…"`-Listener
  auf der **einen** `EventSource` des Containers, nicht am Knoten. Erst
  wenn der nächste Frame dieses Namens eintrifft, prüft sie
  `bodyContains(elt)` und entfernt den toten Listener. Beim
  `hx-trigger`-Zweig feuert sie danach trotzdem noch einmal
  `htmx.trigger(elt, …)` auf dem abgehängten Knoten. Folge: Ein Kärtchen
  darf nach einem Swap keinen neuen Serverzustand brauchen und der
  Ereignisname muss idempotent sein; `sse-connect` gehört deshalb nie auf
  einen Knoten, der selbst getauscht wird. Wer Listener „sofort"
  aufräumen will, müsste die Extension patchen — nicht `events.js`
  danebenstellen.

