#!/usr/bin/env bash
# Instala Mail en el sistema: binario, icono y lanzador.
#
#   sudo ./deploy/install.sh [--user NOMBRE]     instalar o actualizar
#   sudo ./deploy/install.sh --uninstall         quitarlo (no borra tus correos: ~/.local/share/lux-desktop)
#
# Antes: cmake -S . -B build && cmake --build build --target luxmail
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "ejecútalo con sudo" >&2; exit 1; }
HERE=$(cd "$(dirname "$0")/.." && pwd)
APP_USER=${SUDO_USER:-}
UNINSTALL=0
while [ $# -gt 0 ]; do
  case $1 in
    --user) APP_USER=$2; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    *) echo "opción desconocida: $1" >&2; exit 2 ;;
  esac
done

if [ $UNINSTALL -eq 1 ]; then
  [ -n "$APP_USER" ] && runuser -u "$APP_USER" -- env XDG_RUNTIME_DIR="/run/user/$(id -u "$APP_USER")" systemctl --user disable --now mail-service.service 2>/dev/null || true
  rm -f /usr/lib/systemd/user/mail-service.service
  rm -f /usr/local/bin/mail-desktop /usr/share/applications/mail-desktop.desktop /usr/share/icons/hicolor/256x256/apps/mail-desktop.png
  rm -rf /opt/mail-desktop
  echo "Desinstalado. Tus correos y ajustes se han conservado."
  exit 0
fi

[ -n "$APP_USER" ] && [ "$APP_USER" != root ] || { echo "indica tu usuario: --user NOMBRE" >&2; exit 2; }
id "$APP_USER" >/dev/null || { echo "no existe el usuario $APP_USER" >&2; exit 2; }
BIN=$HERE/build/luxmail
[ -x "$BIN" ] || { echo "falta $BIN: compila primero (cmake --build build --target luxmail)" >&2; exit 1; }

echo "==> Instalando en /usr/local/bin/mail-desktop"
# `install` borra el destino antes de copiar: sirve aunque la app esté abierta.
install -m 0755 "$BIN" /usr/local/bin/mail-desktop
install -Dm 0644 "$HERE/app/icon.png" /usr/share/icons/hicolor/256x256/apps/mail-desktop.png
install -Dm 0644 "$HERE/deploy/mail-desktop.desktop" /usr/share/applications/mail-desktop.desktop
install -Dm 0644 "$HERE/deploy/mail-service.service" /usr/lib/systemd/user/mail-service.service
gtk-update-icon-cache -qf /usr/share/icons/hicolor 2>/dev/null || true

# Una copia vieja en ~/.local tapa la instalada: su .desktop gana al de /usr/share (mismo id, así que la barra de
# tareas lo sigue encontrando) y ~/.local/bin va antes en el PATH.
USER_HOME=$(getent passwd "$APP_USER" | cut -d: -f6)
rm -f "$USER_HOME/.local/bin/mail-desktop" "$USER_HOME/.local/share/applications/mail-desktop.desktop"
runuser -u "$APP_USER" -- update-desktop-database -q "$USER_HOME/.local/share/applications" 2>/dev/null || true

# Para que la ventana busque actualizaciones: de qué repositorio y commit se instaló.
install -d /opt/mail-desktop
echo "$HERE" > /opt/mail-desktop/source
runuser -u "$APP_USER" -- git -C "$HERE" rev-parse HEAD > /opt/mail-desktop/version 2>/dev/null || rm -f /opt/mail-desktop/version

# El servicio (sin ventana) sincroniza y sirve la API local aunque Mail no esté abierto: se activa para el usuario y se reinicia
# para que ejecute el binario nuevo.
USER_RT="XDG_RUNTIME_DIR=/run/user/$(id -u "$APP_USER")"
if [ -d "/run/user/$(id -u "$APP_USER")" ]; then
  runuser -u "$APP_USER" -- env $USER_RT systemctl --user daemon-reload
  runuser -u "$APP_USER" -- env $USER_RT systemctl --user enable mail-service.service 2>&1 | tail -1 || true
  runuser -u "$APP_USER" -- env $USER_RT systemctl --user restart mail-service.service || echo "(no se pudo arrancar el servicio de Mail ahora; arrancará en el próximo inicio de sesión)"
fi
echo "Listo. Ábrelo desde el menú de aplicaciones o con: mail-desktop"
