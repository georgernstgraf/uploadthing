# WLAN AP Config

## MikroTik

- /interface/wireless/set wlan1 default-forwarding=no
- /export show-sensitive file=tik_config
- /system backup save name=tik_backup password=<password-not-revealed>

## Firmware-Matrix RB951Ui-2HnD (Stand 2026-12-01, #180)

Board: RB951Ui-2HnD rev r3, mipsbe, AR9300-Radio (Legacy-`wireless`-Paket,
NICHT das neuere `wifi`-Paket).

| Version                  | Radio/Verhalten auf DIESEM Board                    |
| ------------------------ | --------------------------------------------------- |
| **7.23.8 (long-term)**   | **known-good, aktuell installiert** (ROS+wireless+RouterBOOT) |
| 7.24.5 (stable)          | flaky: Radio startet nach Reboot unzuverlässlich, Clients fliegen raus (seit Ende-Okt-Upgrade) |
| 7.24.6 / 7.24.7 (long-term) | Radio startet gar nicht (getestet 2026-12-01)     |
| 7.25.2 (stable)          | Radio startet gar nicht (getestet 2026-12-01)       |

- **Regel: keine RouterOS-Version > 7.23.8 auf diesem Board.** Das
  Legacy-AR9300-WLAN ist in der 7.24er/7.25er-Generation gebrochen
  (Forenberichte bestätigen 7.23.8 -> 7.24.x als Bruchkante). RouterBOOT,
  `routeros`- und `wireless`-Paket müssen immer auf dieselbe Version
  gematcht werden; Mismatch (z. B. ROS 7.24.5 + BOOT 7.25.2) macht das
  Radio zusätzlich instabil.
- RouterOS-Pakete liegen auf `download.mikrotik.com/routeros/<ver>/`
  (`routeros-<ver>-mipsbe.npk`, `wireless-<ver>-mipsbe.npk`); der Tik
  hat normalerweise kein eigenes Internet -> Download auf der Dell,
  Upload per `scp <npk> tik:/`.
- Der App-Poller liest `GET /rest/interface/wireless/registration-table`.
  Achtung bei einem künftigen Hardware-Ersatz: neuere MikroTiks mit
  `wifi`-Paket haben stattdessen `/rest/interface/wifi/registration-table`
  (App-Anpassung + Config-Schalter nötig). Kapazität: das Board ist mit
  35 Prüfungsteilnehmern am Limit; Ersatzkandidat sollte dual-band sein.

## Downgrade-Prozedur (2026-12-01, #180)

1. npks beider Pakete per `scp` auf den Tik hochladen.
2. **Sofort** `/system package downgrade` (rebootet automatisch). Wichtig:
   ein normaler Reboot **verwirft** ältere npks ohne Installation — die
   Dateien müssen beim `downgrade`-Befehl noch liegen.
3. Nach dem Boot `/system routerboard print`: wenn `upgrade-firmware` von
   `current-firmware` abweicht, `/system routerboard upgrade` + Reboot.
4. Verifikation: `/interface wireless print` zeigt `R`-Flag;
   Registration-Tabelle füllt sich; App-Log zeigt `uploadthing ... via
   rest-api`.

Nach einem Versionssprung regeneriert RouterOS den SSH-Hostkey
("host key uses insecure RSA public exponent", loggt unter `ssh,critical`)
-> `ssh-keygen -R` + neu akzeptieren; Fingerprint vorher gegen die
Logzeile prüfen.

## Backup & Logging (seit 2026-12-01, #180)

- Pre-Upgrade-Sicherung liegt in `appliance/Mikrotik/backups/`
  (`tik_export_preupgrade.rsc` hide-sensitive, `tik_backup_preupgrade.backup`)
  — **lokal auf der Dell, per .gitignore vom Repo ausgeschlossen**
  (die `.backup`-Datei enthält unverschlüsselte Secrets).
- Disk-Logging aktiv: `system,error` + `system,critical` +
  `wireless,info` -> Flash (`/system logging action` name `disklog`,
  Datei `tik-log.0.txt`). RAM-Logs überleben keinen Reboot; ohne
  Disk-Logging ist keine Crash-Historie möglich.
