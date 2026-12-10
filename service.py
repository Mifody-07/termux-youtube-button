import hashlib
import hmac
import json
import queue
import re
import secrets
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOME = Path.home()
CONFIG = HOME / ".config/yd"
DATA = HOME / ".local/share/yd"
PORT = 18765
jobs = queue.Queue(maxsize=24)
token = (CONFIG / "token").read_text().strip()
states = {}
pending = {}
lock = threading.Condition()


def report(job_id, label, percent=None, done=False):
    with lock:
        revision = states.get(job_id, {}).get("revision", 0) + 1
        states[job_id] = dict(label=label, percent=percent, done=done, revision=revision)
        lock.notify_all()
        if len(states) > 160:
            oldest = next((key for key, value in states.items() if value["done"]), None)
            if oldest:
                del states[oldest]


def download(job):
    job_id, kind, item, audio = job
    report(job_id, "Получаю информацию")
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
        "--progress", "--progress-delta", "0.15", "--color", "never",
        "--progress-template",
        "download:YD|%(info.playlist_index)s|%(progress._percent_str)s|%(progress.status)s",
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
    with subprocess.Popen(command + ["--", url], stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, text=True, errors="replace") as proc:
        for line in proc.stdout:
            print(line.rstrip(), flush=True)
            if line.startswith("YD|"):
                _, index, percent, phase = line.strip().split("|", 3)
                prefix = f"Запись {index}: " if playlist and index.isdigit() else ""
                number = re.fullmatch(r"([\d.]+)%", percent.strip())
                if phase == "finished":
                    report(job_id, prefix + "Обработка файла")
                else:
                    report(job_id, prefix + "Загрузка", float(number[1]) if number else None)
        if proc.wait():
            raise RuntimeError("Подробности в Termux")


def worker():
    while True:
        job = jobs.get()
        try:
            download(job)
            report(job[0], "Готово", 100, True)
            print("Готово", flush=True)
        except Exception as error:
            report(job[0], "Ошибка загрузки. Подробнее в Termux", done=True)
            print(f"Ошибка загрузки: {error}", flush=True)
        finally:
            with lock:
                if pending.get(job[1:]) == job[0]:
                    del pending[job[1:]]
            jobs.task_done()


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body):
        payload = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if self.path not in ("/download", "/status", "/pair"):
            return self.send_error(404)
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode(),
                                   f"Bearer {token}".encode()):
            return self.send_error(403)
        if self.path == "/pair":
            return self.reply(200, {"paired": True})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2048:
                return self.send_error(400)
            data = json.loads(self.rfile.read(length))
            if self.path == "/status":
                with lock:
                    job_id = data["job"]
                    state = states.get(job_id)
                    if state and not state["done"] and state["revision"] == data.get("revision"):
                        lock.wait_for(lambda: states.get(job_id) is not state, timeout=8)
                        state = states.get(job_id)
                return self.reply(200 if state else 404, state)
            kind, item, audio = data["kind"], data["id"], data["audio"]
            pattern = {"video": r"[\w-]{11}", "playlist": r"[\w-]{2,150}"}[kind]
            if type(audio) is not bool or not re.fullmatch(pattern, item, re.ASCII):
                return self.send_error(400)
            key = (kind, item, audio)
            with lock:
                job_id = pending.get(key)
                if not job_id:
                    job_id = secrets.token_hex(8)
                    jobs.put_nowait((job_id, *key))
                    pending[key] = job_id
                    report(job_id, "В очереди")
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)
        except queue.Full:
            return self.send_error(429)
        self.reply(202, {"job": job_id})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    for _ in range(2):
        threading.Thread(target=worker, daemon=True).start()
    print("Ключ для кнопки Firefox:", token, flush=True)
    print("Ожидаю загрузки. Эту сессию Termux можно свернуть.", flush=True)
    server.serve_forever()
