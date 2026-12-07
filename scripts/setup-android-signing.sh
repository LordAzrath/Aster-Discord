#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
REPO="LordAzrath/Aster-Discord"
KEY_DIR="$HOME/.config/aster"
KEYSTORE="$KEY_DIR/aster-companion-release.jks"
ALIAS="aster-companion"

echo "=== Aster Companion App signing setup ==="
if ! command -v keytool >/dev/null 2>&1; then
  echo "keytool is missing. Install Java first with: pkg install openjdk-17"
  exit 1
fi
if ! command -v gh >/dev/null 2>&1; then
  echo "GitHub CLI (gh) is required. Install it and authenticate first."
  exit 1
fi
gh auth status >/dev/null
mkdir -p "$KEY_DIR"
chmod 700 "$KEY_DIR"

if [ -f "$KEYSTORE" ]; then
  echo "Reusing existing signing key: $KEYSTORE"
else
  echo "Creating the permanent signing key."
  echo "When keytool asks for the keystore password and key password, use the SAME strong password."
  keytool -genkeypair -v -keystore "$KEYSTORE" -storetype JKS -keyalg RSA -keysize 3072 -validity 10000 -alias "$ALIAS" -dname "CN=Aster Companion App, OU=Personal, O=Aster, C=GB"
  chmod 600 "$KEYSTORE"
fi

echo
echo "Enter the signing password you used in keytool."
read -r -s -p "Signing password: " SIGNING_PASSWORD
printf '\n'
if [ -z "$SIGNING_PASSWORD" ]; then echo "Password cannot be empty."; exit 1; fi
if ! keytool -list -keystore "$KEYSTORE" -storepass "$SIGNING_PASSWORD" -alias "$ALIAS" >/dev/null 2>&1; then
  echo "That password or alias did not unlock the signing key. Nothing was uploaded."
  exit 1
fi

echo "Uploading GitHub Actions secrets..."
base64 "$KEYSTORE" | tr -d '\n' | gh secret set ASTER_KEYSTORE_BASE64 --repo "$REPO"
printf '%s' "$SIGNING_PASSWORD" | gh secret set ASTER_KEYSTORE_PASSWORD --repo "$REPO"
printf '%s' "$SIGNING_PASSWORD" | gh secret set ASTER_KEY_PASSWORD --repo "$REPO"
unset SIGNING_PASSWORD
echo "Signing setup complete."
echo "Back up $KEYSTORE and its password somewhere private. Never commit or send either."
