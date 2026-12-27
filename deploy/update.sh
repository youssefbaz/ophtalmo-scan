#!/usr/bin/env bash
# Met à jour OphtalmoScan sur le serveur, avec sauvegarde et retour arrière automatique.
#   sudo bash deploy/update.sh [branche]          (par défaut : redesign)
# Variables si l'installation diffère : APP_DIR=/opt/ophtalmo SERVICE=ophtalmo URL=http://127.0.0.1:8000
set -Eeuo pipefail
BRANCH=${1:-redesign}
APP_DIR=${APP_DIR:-/opt/ophtalmo}; SERVICE=${SERVICE:-ophtalmo}; URL=${URL:-http://127.0.0.1:8000}
die() { echo "ERREUR : $*" >&2; exit 1; }
say() { echo "==> $*"; }

[ -f "$APP_DIR/app.py" ] || die "aucune application dans $APP_DIR (indiquez APP_DIR=…)"
[ -f "$APP_DIR/.env" ]   || die "pas de fichier .env dans $APP_DIR"
cd "$APP_DIR"
if [ -x venv/bin/python ]; then PY=$APP_DIR/venv/bin/python; elif [ -x .venv/bin/python ]; then PY=$APP_DIR/.venv/bin/python; else die "environnement Python introuvable (venv ou .venv)"; fi
systemctl cat "$SERVICE" >/dev/null 2>&1 || die "service systemd « $SERVICE » introuvable (indiquez SERVICE=…)"
grep -q '^FIELD_ENCRYPTION_KEY=.' .env || die "FIELD_ENCRYPTION_KEY absente du fichier .env : arrêt, les données seraient illisibles"

OWNER=$(stat -c %U app.py)
as() { if [ "$(id -un)" = "$OWNER" ]; then "$@"; else sudo -u "$OWNER" -- "$@"; fi; }
[ -z "$(as git status --porcelain --untracked-files=no)" ] || die "des fichiers ont été modifiés sur le serveur. Voir « git status »."
OLD=$(as git rev-parse HEAD)
as git fetch --quiet origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" || die "branche « $BRANCH » introuvable"

env_get() { "$PY" -c 'import sys; from dotenv import dotenv_values; print(dotenv_values(".env").get(sys.argv[1]) or "")' "$1"; }
DATABASE_URL=$(env_get DATABASE_URL); DB=$(env_get OPHTALMO_DB_PATH)
if [ -z "$DATABASE_URL" ] && [ -z "$DB" ]; then
  DB=$(as env -u DATABASE_URL "$PY" -c 'from database.connection import DB_PATH; print(DB_PATH)')
fi
[ -n "$DATABASE_URL" ] || [ -f "$DB" ] || die "base de données introuvable : $DB"

SAVE=$APP_DIR/backups/avant-maj-$(date +%Y%m%d-%H%M%S)
STARTED=0
rollback() {
  trap - ERR
  [ "$STARTED" = 1 ] || { echo "Rien n'a été changé." >&2; systemctl start "$SERVICE" || true; exit 1; }
  echo "ÉCHEC : retour à la version précédente." >&2
  systemctl stop "$SERVICE" || true
  as git checkout --quiet --detach "$OLD"
  if [ -n "$DATABASE_URL" ]; then
    echo "Base PostgreSQL : à restaurer à la main depuis $SAVE/base.sql si la mise à jour l'a modifiée." >&2
  else
    rm -f "$DB-wal" "$DB-shm"; cp -p "$SAVE/base.db" "$DB"; chown "$OWNER" "$DB"
  fi
  "$PY" -m pip install --quiet -r requirements.txt || true
  systemctl start "$SERVICE"
  exit 1
}
trap rollback ERR

say "Arrêt de l'application"
systemctl stop "$SERVICE"
say "Sauvegarde dans $SAVE"
as mkdir -p "$APP_DIR/backups"; mkdir -m 700 "$SAVE"
cp -p .env "$SAVE/env"
if [ -n "$DATABASE_URL" ]; then
  pg_dump --no-password --file "$SAVE/base.sql" "$DATABASE_URL"
else
  "$PY" - "$DB" "$SAVE/base.db" <<'PY'
import sqlite3, sys
src, dst = sqlite3.connect(sys.argv[1]), sqlite3.connect(sys.argv[2])
src.backup(dst)
assert dst.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
PY
fi
if [ -d uploads ]; then tar czf "$SAVE/uploads.tgz" uploads; fi

STARTED=1
say "Installation de la version $BRANCH"
as git checkout --quiet -B "$BRANCH" "origin/$BRANCH"
as "$PY" -m pip install --quiet -r requirements.txt
say "Mise à jour de la base"
as "$PY" -c 'import app' >/dev/null
systemctl start "$SERVICE"

say "Vérification"
for _ in $(seq 30); do
  if "$PY" -c 'import sys,urllib.request as u; sys.exit(u.urlopen(u.Request(sys.argv[1], headers={"X-Forwarded-Proto": "https"}), timeout=3).status != 200)' "$URL/api/ready" 2>/dev/null; then
    trap - ERR
    echo; echo "Terminé : $(as git log -1 --format='%h %s')"
    echo "Sauvegarde : $SAVE"
    echo "Copiez ce dossier hors du serveur. Il contient la clé qui rend les dossiers lisibles : gardez-le secret."
    exit 0
  fi
  sleep 1
done
journalctl -u "$SERVICE" -n 30 --no-pager >&2 || true
false
