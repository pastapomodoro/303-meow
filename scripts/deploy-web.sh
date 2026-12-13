#!/usr/bin/env bash
# Pubblica web/ sui due progetti Vercel (non sono collegati al repo: un push
# su GitHub non li aggiorna).
#
# Uso:  scripts/deploy-web.sh             controlla, pubblica e verifica
#       scripts/deploy-web.sh --dry-run   controlla soltanto
set -euo pipefail

WEB="$(cd "$(dirname "${BASH_SOURCE[0]}")/../web" && pwd)"
PROGETTI=(acidlab 303-meow)

DRY=0
case "${1:-}" in
  "") ;;
  --dry-run) DRY=1 ;;
  *) echo "uso: $0 [--dry-run]" >&2; exit 2 ;;
esac

cd "$WEB"

# Ogni file citato da pagina, manifest e fogli di stile deve esistere.
riferimenti() {
  grep -ohE '(src|href)="[^"#:]+"' index.html | sed -E 's/^[a-z]+="(.*)"$/\1/'
  grep -ohE '"assets/[^"]+"' manifest.webmanifest | tr -d '"'
  grep -ohE "url\([\"']?[^)\"']+" css/*.css | sed -E "s/^url\([\"']?//; s#^\.\./##"
}
TOTALE=0
MANCANTI=0
while IFS= read -r f; do
  TOTALE=$((TOTALE + 1))
  if [[ ! -f "$f" ]]; then echo "manca: $f" >&2; MANCANTI=$((MANCANTI + 1)); fi
done < <(riferimenti | sort -u)
echo "file citati: $TOTALE, mancanti: $MANCANTI"
if (( MANCANTI )); then exit 1; fi

if [[ -n "$(git status --porcelain . 2>/dev/null)" ]]; then
  echo "nota: web/ ha modifiche non committate"
fi
if (( DRY )); then echo "--dry-run: non pubblico"; exit 0; fi

# Da una copia: "vercel link" scrive una cartella .vercel dove viene lanciato.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cp -R "$WEB" "$TMP/web"
cd "$TMP/web"
for p in "${PROGETTI[@]}"; do
  echo "deploy su $p"
  rm -rf .vercel
  vercel link --yes --project "$p" >/dev/null
  vercel deploy --prod --yes >/dev/null
done

# Quello che risponde online deve essere quello che c'è su disco.
sleep 5
cd "$WEB"
ESITO=0
for p in "${PROGETTI[@]}"; do
  DIVERSI=0
  for f in index.html css/*.css js/*.js; do
    url="https://$p.vercel.app/${f#index.html}"
    if ! curl -fsS --max-time 30 "$url" -o "$TMP/live" || ! cmp -s "$f" "$TMP/live"; then
      echo "  diverso: $url"; DIVERSI=$((DIVERSI + 1))
    fi
  done
  if (( DIVERSI )); then ESITO=1; else echo "https://$p.vercel.app aggiornato"; fi
done
if (( ESITO )); then echo "La cache può metterci qualche secondo: riprova la verifica fra poco."; fi
exit $ESITO
