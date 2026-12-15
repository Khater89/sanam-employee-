#!/bin/sh
# ينسخ محرّك أداة سنام (قواعد الهيئة + محرّك الأسعار) من ريبو الأداة، عشان الموظفين يحسبوا بنفس أرقام الأداة بالزبط.
set -e
REF="${1:-main}"
BASE="https://raw.githubusercontent.com/Khater89/sanam-pv-react-/$REF/lib/engine"
DIR="$(dirname "$0")/../src/engine"
for f in jo-rules.js price.js; do
  curl -fsSL "$BASE/$f" -o "$DIR/$f"
  echo "updated $f from $REF"
done
