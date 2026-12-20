#!/bin/sh
# Assemble le code du site : les morceaux de site/app/ (dans l'ordre de leur numéro) forment docs/app.js.
# On modifie les morceaux, jamais docs/app.js directement. Aucun outil à installer.
set -eu
cd "$(dirname "$0")"
cat site/app/[0-9][0-9]-*.js > docs/app.js
echo "docs/app.js assemblé ($(wc -l < docs/app.js) lignes)"
