import hashlib
import hmac
import json
import queue
import re
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HOME = Path.home()
CONFIG = HOME / ".config/yd"
DATA = HOME / ".local/share/yd"
PORT = 18765
jobs = queue.Queue(maxsize=24)
token = (CONFIG / "token").read_text().strip()


def download(job):
    kind, item, audio = job
    root = Path((CONFIG / "folder").read_text().strip()).expanduser()
    playlist = kind == "playlist"
    category = "Аудио" if audio else "Видео"
    template = (
        f"Плейлисты/%(playlist_title).100B [%(playlist_id)s]/{category}/"
        "%(playlist_index)03d - " if playlist else f"{category}/"
    ) + "%(title).150B [%(id)s].%(ext)s"
    command = [
        str(DATA / "venv/bin/yt-dlp"), "--ignore-config", "--newline",
        "--js-runtimes", "node", "-P", str(root), "-o", template,
    ]
    if playlist:
        digest = hashlib.sha256(f"{root}:{item}:{category}".encode()).hexdigest()
        command += ["--yes-playlist", "--download-archive", str(DATA / digest)]
        url = "https://www.youtube.com/playlist?list=" + item
    else:
        command += ["--no-playlist"]
        url = "https://www.youtube.com/watch?v=" + item
    if audio:
        command += ["-f", "bestaudio/best", "-x", "--audio-format", "best"]
    print(f"Загрузка: {url} ({category})", flush=True)
    subprocess.run(command + ["--", url], check=True)


def worker():
    while True:
        try:
            download(jobs.get())
            print("Готово", flush=True)
        except Exception as error:
            print(f"Ошибка загрузки: {error}", flush=True)
        finally:
            jobs.task_done()


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/download":
            return self.send_error(404)
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode(),
                                   f"Bearer {token}".encode()):
            return self.send_error(403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2048:
                return self.send_error(400)
            data = json.loads(self.rfile.read(length))
            kind, item, audio = data["kind"], data["id"], data["audio"]
            pattern = {"video": r"[\w-]{11}", "playlist": r"[\w-]{2,150}"}[kind]
            if type(audio) is not bool or not re.fullmatch(pattern, item, re.ASCII):
                return self.send_error(400)
            jobs.put_nowait((kind, item, audio))
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)
        except queue.Full:
            return self.send_error(429)
        self.send_response(202)
        self.end_headers()


if __name__ == "__main__":
    server = HTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=worker, daemon=True).start()
    print("Ключ для кнопки Firefox:", token, flush=True)
    print("Ожидаю загрузки. Эту сессию Termux можно свернуть.", flush=True)
    server.serve_forever()
