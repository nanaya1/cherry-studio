set -eu

scripts_directory="$(/usr/bin/dirname "$0")"
directory="${3%/}/Library/Application Support/MEA-Cowork-Enterprise"
destination="$directory/installation.json"
source_file="$scripts_directory/validated-deployment.json"
replace_sample=false

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

safe_directory() {
  [ ! -L "$1" ] && [ -d "$1" ] &&
    [ "$(/usr/bin/stat -f '%u' "$1")" = 0 ] &&
    [ "$((0$(/usr/bin/stat -f '%Lp' "$1") & 022))" -eq 0 ]
}

read_string() {
  /usr/bin/plutil -extract "$1" raw -expect string -o - "$2"
}

validate_config() {
  if /usr/bin/plutil -type schemaVersion "$1" >/dev/null 2>&1; then
    version="$(/usr/bin/plutil -extract schemaVersion raw -expect integer -o - "$1")" &&
      [ "$version" = 1 ] || fail 'Invalid Cowork deployment configuration version.'
  fi
  origin="$(read_string orgServerBaseUrl "$1")" &&
    printf '%s\n' "$origin" | /usr/bin/grep -Eq '^https?://([[:alnum:].-]+|\[[0-9a-fA-F:]+\])(:[0-9]{1,5})?/?$' ||
    fail 'The Cowork API address must be an HTTP or HTTPS origin.'
  if /usr/bin/plutil -type orgWebBaseUrl "$1" >/dev/null 2>&1; then
    web_url="$(read_string orgWebBaseUrl "$1")" &&
      printf '%s\n' "$web_url" | /usr/bin/grep -Eq '^https?://([[:alnum:].-]+|\[[0-9a-fA-F:]+\])(:[0-9]{1,5})?(/[^[:space:]?#]*)?$' ||
      fail 'Invalid Cowork management Web address.'
  fi
  if /usr/bin/plutil -type orgRsaPublicKey "$1" >/dev/null 2>&1; then
    public_key="$(read_string orgRsaPublicKey "$1")" &&
      printf '%s\n' "$public_key" | /usr/bin/grep -Eq '^[A-Za-z0-9+/]+={0,2}$' ||
      fail 'Invalid Cowork RSA public key.'
  fi
}

check_deployment() {
  safe_directory "${3%/}/Library/Application Support" ||
    fail 'The system Application Support directory is missing or unsafe.'
  if [ -e "$directory" ] || [ -L "$directory" ]; then
    safe_directory "$directory" || fail 'The Cowork deployment directory is unsafe.'
  fi
  if [ -e "$destination" ] || [ -L "$destination" ]; then
    [ ! -L "$destination" ] && [ -f "$destination" ] &&
      [ "$(/usr/bin/stat -f '%u' "$destination")" = 0 ] &&
      [ "$((0$(/usr/bin/stat -f '%Lp' "$destination") & 022))" -eq 0 ] ||
      fail 'The existing Cowork deployment configuration is unsafe.'
    validate_config "$destination"
    [ -f "$source_file" ] || return 0
    installed_url="$(read_string orgServerBaseUrl "$destination")"
    requested_url="$(read_string orgServerBaseUrl "$source_file")"
    if [ "${installed_url%/}" != "${requested_url%/}" ]; then
      # Older test installers persisted this placeholder before the real service was known.
      [ "${installed_url%/}" = 'https://cowork.intra.example.com' ] ||
        fail 'This Mac is already configured for a different Cowork deployment.'
      replace_sample=true
    fi
  fi
}
