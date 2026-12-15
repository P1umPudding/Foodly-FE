# VM einrichten: Foodly-Backend auf der Oracle ARM-VM

Schritt-für-Schritt-Anleitung von der frischen VM bis zum laufenden, abgesicherten Backend mit Auto-Update und Backup.
Überblick und Hintergründe: `docs/deployment.md`. Alle Dateien, auf die hier verwiesen wird, liegen im Backend-Fork
`Stortox/foodly-backend` unter `deploy/`.

**Annahmen:** Ubuntu 24.04 (aarch64), Benutzer `ubuntu`, Repo unter `/home/ubuntu/foodly-backend`. Davon gehen die
systemd-Units im Fork aus. Wer abweicht, muss `User=` und `WorkingDirectory=` in den Units anpassen.

**Sicherheitsprinzip:** Von außen sind nur SSH (Login nur per Schlüssel) sowie HTTP/HTTPS (Caddy) erreichbar.
Postgres und das Backend sind nur im Docker-Netz sichtbar. Sicherheitsupdates spielt die VM selbst ein. Gegen den
Totalverlust gibt es ein verschlüsseltes Backup außerhalb der VM.

> Befehle mit `$` laufen auf deinem Rechner, alle anderen auf der VM.
> Lass bei Schritt 3 (SSH) **immer eine zweite SSH-Sitzung offen**, bis der neue Login getestet ist.

---

## 0. Prüfen, was du bekommen hast

```bash
$ ssh -i ~/.ssh/<dein-schlüssel> ubuntu@<VM-IP>
cat /etc/os-release | head -2     # Ubuntu 24.04
uname -m                          # aarch64
nproc; free -h                    # OCPU-Anzahl und RAM
df -h /                           # Boot-Volume (mind. 50 GB)
```

Steht dort Oracle Linux statt Ubuntu, die VM mit dem Image **Canonical Ubuntu 24.04 (aarch64)** neu anlegen. Diese
Anleitung gilt nur für Ubuntu.

## 1. Oracle-Konsole: Netz und IP

1. **Security List** (Networking → Virtual Cloud Networks → dein VCN → Subnetz → Security List) → Ingress Rules.
   Gewünschter Endzustand:

   | Quelle | Protokoll | Port | Zweck |
   |---|---|---|---|
   | `0.0.0.0/0` | TCP | 22 | SSH |
   | `0.0.0.0/0` | TCP | 80 | Caddy (Zertifikat, Weiterleitung auf HTTPS) |
   | `0.0.0.0/0` | TCP | 443 | API |
   | (Standard) | ICMP | Typ 3, Code 4 | MTU-Erkennung, so lassen |

   Alle anderen Ingress-Regeln löschen. Habt ihr beide eine feste IP, bei Port 22 statt `0.0.0.0/0` eure IPs
   eintragen (`x.x.x.x/32`). Das ist optional, weil SSH ohnehin nur Schlüssel annimmt.
2. **Öffentliche IP notieren** (Instance → Primary VNIC). Die ephemere IP bleibt beim Stoppen und Starten erhalten
   und geht erst verloren, wenn die VM gelöscht wird.
3. **Budget-Alarm** steht in `docs/deployment.md` §1, falls noch nicht angelegt.

## 2. System aktualisieren

```bash
sudo apt update && sudo apt full-upgrade -y
sudo timedatectl set-timezone Europe/Berlin
sudo reboot
```

Danach neu einloggen.

## 3. SSH absichern

1. **Schlüssel von Kolja hinzufügen** (jede Person ihr eigener Schlüssel, nie Schlüssel teilen):
   ```bash
   echo 'ssh-ed25519 AAAA… kolja' >> ~/.ssh/authorized_keys
   ```
2. **Härtung** als eigene Datei. Die erste Datei, die eine Option setzt, gewinnt, deshalb die Nummer `10`:
   ```bash
   sudo tee /etc/ssh/sshd_config.d/10-foodly.conf >/dev/null <<'EOF'
   PermitRootLogin no
   PasswordAuthentication no
   KbdInteractiveAuthentication no
   PubkeyAuthentication yes
   AllowUsers ubuntu
   MaxAuthTries 3
   LoginGraceTime 30
   X11Forwarding no
   EOF
   sudo sshd -t && sudo systemctl reload ssh
   ```
   `sshd -t` muss ohne Ausgabe durchlaufen.
3. **Testen in einem neuen Terminal**, die alte Sitzung bleibt offen:
   ```bash
   $ ssh ubuntu@<VM-IP>                                        # klappt
   $ ssh -o PubkeyAuthentication=no ubuntu@<VM-IP>             # muss "Permission denied (publickey)" melden
   ```
4. **fail2ban** sperrt IPs nach mehreren Fehlversuchen:
   ```bash
   sudo apt install -y fail2ban python3-systemd
   sudo tee /etc/fail2ban/jail.local >/dev/null <<'EOF'
   [DEFAULT]
   bantime  = 1h
   findtime = 10m
   maxretry = 5
   backend  = systemd

   [sshd]
   enabled = true
   EOF
   sudo systemctl enable --now fail2ban && sudo systemctl restart fail2ban
   sudo fail2ban-client status sshd      # "Currently banned: …" = läuft
   ```

## 4. Firewall auf der VM (vor Docker!)

Oracles Ubuntu-Image bringt eigene iptables-Regeln mit (`/etc/iptables/rules.v4`), die alles außer SSH ablehnen.
**Kein `ufw` installieren**: Es kollidiert mit diesen Regeln, und Docker umgeht `ufw` ohnehin.

```bash
sudo iptables -L INPUT -n --line-numbers
```

Suche die Zeile `REJECT … reject-with icmp-host-prohibited` (meist Nummer 6) und setze die neuen Regeln **davor**:

```bash
sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
sudo iptables -L INPUT -n --line-numbers    # 80 und 443 stehen jetzt vor REJECT
```

> **Nach der Docker-Installation nie wieder `netfilter-persistent save` ausführen**, sonst werden Dockers eigene
> Regeln mitgespeichert und beim nächsten Boot doppelt geladen. Spätere Änderungen direkt in
> `/etc/iptables/rules.v4` eintragen.

## 5. Automatische Sicherheitsupdates

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades     # "Yes"
sudo tee /etc/apt/apt.conf.d/52foodly >/dev/null <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "05:00";
EOF
sudo unattended-upgrade --dry-run --debug 2>&1 | tail -3   # keine Fehler
```

Ein Neustart nach Kernel-Updates ist unkritisch: Docker startet beim Booten, die Container haben
`restart: unless-stopped`. 05:00 liegt nach dem Backup (03:30 plus bis zu 20 min).

## 6. Swap (für den Rust-Build)

Der Release-Build braucht kurzzeitig viel RAM. Bei 6 GB ist Swap Pflicht, bei 12 GB eine Reserve:

```bash
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h      # Swap: 4.0Gi
```

## 7. Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu

# Log-Rotation, damit Container-Logs die Platte nicht füllen
sudo tee /etc/docker/daemon.json >/dev/null <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
EOF
sudo systemctl restart docker
exit
```

Neu einloggen (damit die Gruppe greift), dann `docker run --rm hello-world`.

Wichtig: Wer in der Gruppe `docker` ist, hat faktisch Root-Rechte. Nur `ubuntu` gehört hinein.

## 8. DNS (Kolja, Cloudflare)

`foodly-api.kolja-kempe.com` als **A-Record** auf die VM-IP, Proxy-Status **„DNS only“** (graue Wolke). Keinen
AAAA-Record anlegen (Begründung in `.env.prod.example`). Prüfen:

```bash
$ dig +short foodly-api.kolja-kempe.com      # zeigt die VM-IP
```

Erst wenn das stimmt, weitermachen. Sonst kann Caddy kein Zertifikat holen.

## 9. Backend einrichten

```bash
git clone https://github.com/Stortox/foodly-backend.git ~/foodly-backend
cd ~/foodly-backend/deploy
cp .env.prod.example .env.prod && chmod 600 .env.prod

PW=$(openssl rand -hex 24)
sed -i \
  -e "s|^API_DOMAIN=.*|API_DOMAIN=foodly-api.kolja-kempe.com|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$PW|" \
  -e "s|^DATABASE_URL=.*|DATABASE_URL=postgres://foodly:$PW@postgres:5432/foodly|" \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" \
  -e "s|^PASSWORD_PEPPER=.*|PASSWORD_PEPPER=$(openssl rand -hex 32)|" \
  -e "s|^CORS_ALLOWED_ORIGINS=.*|CORS_ALLOWED_ORIGINS=https://foodly.kolja-kempe.com,capacitor://localhost,https://localhost|" \
  .env.prod
unset PW

grep -v -E 'PASSWORD|SECRET|PEPPER|DATABASE_URL' .env.prod | grep -v '^#' | grep .   # Kontrolle ohne Geheimnisse
```

`REGISTRATION_MODE=invite` bleibt so: Registrieren geht nur mit Einladungscode.

**Den Inhalt von `.env.prod` sofort in den Passwort-Manager legen, für euch beide.** Ohne `PASSWORD_PEPPER` passt
kein Passwort mehr, und der Pepper darf sich nie ändern.

**Erster Start** über dasselbe Skript, das später der Timer nutzt. Es checkt `production` aus, baut mit dem
Commit-Hash und wartet auf `/health`. Der erste Build auf ARM dauert etwa 15–40 Minuten:

> **Vorher prüfen:** `production` im Fork muss mindestens BD1 (`940b013`) enthalten, sonst fehlt nach dem Checkout
> `auto-update.sh`, und `/health` meldet keinen Commit. Falls nicht: PR `main` → `production` (Merge-Commit), dann
> `git fetch origin production && git checkout --detach origin/production` und erst dann das Skript starten.

```bash
cd ~/foodly-backend/deploy
./auto-update.sh          # als ubuntu, nie mit sudo
```

Am Ende steht `deployed <sha>`. Prüfen:

```bash
$ curl https://foodly-api.kolja-kempe.com/api/v1/health    # {"status":"ok", … "commit":"<sha>"}
docker compose -f docker-compose.prod.yml --env-file .env.prod ps   # postgres, backend healthy, caddy up
sudo ss -tlnp     # nach außen nur :22, :80, :443 (127.0.0.53 ist der lokale DNS, ok)
$ nc -zv -w3 <VM-IP> 5432    # vom eigenen Rechner: muss fehlschlagen ("timed out" oder "refused" = richtig)
```

## 10. Auto-Update aus `production`

```bash
cd ~/foodly-backend
sudo cp deploy/systemd/foodly-update.service deploy/systemd/foodly-update.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now foodly-update.timer
systemctl list-timers foodly-update.timer
journalctl -u foodly-update -n 50
```

Ab jetzt gilt: Release = PR `main` → `production` im Fork mergen. Spätestens nach 5 Minuten plus Build-Zeit läuft
der neue Stand (`docs/deployment.md` §6). Im Clone nichts von Hand ändern, sonst verweigert das Skript den Deploy.

## 11. Backup nach Cloudflare R2

Die Anleitung steht in `deploy/BACKUP.md` im Fork, Abschnitt „Setup (once)“. Kurzfassung:

1. R2-Bucket `foodly-backup` und ein API-Token nur für diesen Bucket anlegen (Kolja, Cloudflare).
2. Den Backup-Block in `.env.prod` füllen, `RESTIC_PASSWORD=$(openssl rand -hex 32)`, **auch in den
   Passwort-Manager**.
3. `restic init`, dann den Timer installieren (Befehle in BACKUP.md).
4. Optional `BACKUP_NOTIFY_URL` mit einem geheimen ntfy-Topic setzen, damit ein Fehlschlag aufs Handy kommt.
5. **Restore-Probe** auf einem anderen Rechner (BACKUP.md, „Restore probe“). Erst danach gilt das Backup als
   vorhanden.

## 12. Erste Nutzer einladen

```bash
cd ~/foodly-backend/deploy
docker compose -f docker-compose.prod.yml --env-file .env.prod exec backend invite create --count 3 --note "Familie"
```

Der Link lautet `https://foodly.kolja-kempe.com/register?code=<CODE>`.

## 13. Optional, aber empfehlenswert

- **Uptime-Check** von außen (z. B. UptimeRobot oder Better Stack, Free-Tarif) auf
  `https://foodly-api.kolja-kempe.com/api/v1/health`, Mail an euch beide.
- **Oracle Boot-Volume-Backup** (Block Storage → Boot Volume → Backup Policy „Bronze“). Liegt im Free-Kontingent
  nur bis 5 Backups, vorher prüfen. Ersetzt das R2-Backup nicht.

## Abschluss-Checkliste

> **Stand 15.12.2026 (laut Kolja):** Die Prod-VM läuft, Schritte 0–11 sind erledigt, einschließlich Backup nach R2, Timer, erstem Backup und Restore-Probe der DB. Das FE ist live auf `foodly.kolja-kempe.com` und wird über `production` automatisch deployt. Die Liste bleibt als Vorlage für eine Neueinrichtung.

- [x] Login ohne Schlüssel wird abgelehnt, `fail2ban-client status sshd` läuft
- [x] Security List: nur 22, 80, 443 (plus ICMP)
- [x] `iptables -L INPUT`: 80/443 vor REJECT, kein `ufw`
- [x] `unattended-upgrades` aktiv, Auto-Reboot 05:00
- [x] `/api/v1/health` liefert `ok` und den `production`-SHA, Port 5432 von außen zu
- [x] `foodly-update.timer` und `foodly-backup.timer` in `systemctl list-timers`
- [x] `.env.prod` (inkl. Pepper und `RESTIC_PASSWORD`) im Passwort-Manager
- [x] Restore-Probe erfolgreich
- [x] FE-Release (`production` im FE-Repo) zeigt auf die API, Login klappt

## Alltag

| Was | Befehl (in `~/foodly-backend/deploy`) |
|---|---|
| Status | `docker compose -f docker-compose.prod.yml --env-file .env.prod ps` |
| Backend-Log | `… logs --tail 100 backend` |
| Letzte Deploys | `journalctl -u foodly-update -n 50` |
| Letzte Backups | `journalctl -u foodly-backup.service -n 50` |
| Gesperrte IPs | `sudo fail2ban-client status sshd` |
| Neustart nötig? | `cat /var/run/reboot-required 2>/dev/null` |

**Nie** `docker compose … down -v` auf der VM: Das löscht Datenbank und Bilder.
