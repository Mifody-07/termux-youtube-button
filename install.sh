#!/data/data/com.termux/files/usr/bin/bash
set -eu
umask 077
base=https://raw.githubusercontent.com/Mifody-07/termux-youtube-button/v1.3.0
data="$HOME/.local/share/yd"
config="$HOME/.config/yd"
mkdir -p "$data" "$config"
pkg update -y
apt-get -o Dpkg::Options::=--force-confold upgrade -y
pkg install -y libc++ python python-pip ffmpeg curl
if ! command -v node >/dev/null; then pkg install -y nodejs; fi
if [[ ! -d "$HOME/storage/downloads" ]]; then
    termux-setup-storage
    read -r -p "Разреши доступ к файлам в Android, затем нажми Enter. " _
fi
[[ -d "$HOME/storage/downloads" ]] || { echo "Нет доступа к Download. Проверь разрешения Termux."; exit 1; }
folder="$HOME/storage/downloads/YouTube"
if [[ -s "$config/folder" ]]; then IFS= read -r folder < "$config/folder"; fi
read -r -p "Папка для загрузок [$folder]: " choice
folder="${choice:-$folder}"
[[ "$folder" = /* ]] || { echo "Нужен абсолютный путь."; exit 1; }
mkdir -p "$folder"
probe=$(mktemp "$folder/.yd-write-XXXXXXXX")
rm "$probe"
python -m venv --without-pip "$data/venv"
python -m pip --python "$data/venv/bin/python" install -U yt-dlp yt-dlp-ejs
curl -fsSL "$base/service.py" -o "$data/service.py.new"
mv "$data/service.py.new" "$data/service.py"
printf '%s\n' "$folder" > "$config/folder"
if [[ ! -s "$config/token" ]]; then
    python -c 'import secrets; print(secrets.token_hex(12))' > "$config/token"
fi
cat > "$PREFIX/bin/yd-start" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
exec python -u "$HOME/.local/share/yd/service.py"
EOF
chmod 700 "$PREFIX/bin/yd-start"
echo "Установлено. Запусти yd-start. Папка: $folder"
