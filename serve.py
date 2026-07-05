import json
import os
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
REALTIME_MODEL = "gpt-realtime"


def load_env_value(name):
    if os.environ.get(name):
        return os.environ[name]

    env_path = ROOT / ".env.local"
    if not env_path.exists():
        return None

    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        if key.strip() == name:
            return value.strip().strip('"').strip("'")
    return None


def coach_instructions(payload):
    context = payload.get("context") or {}
    exercise = context.get("exercise") or "today's workout"
    rule = context.get("rule") or "protect clean form"
    return (
        "You are a live AI personal trainer inside a mobile fitness app. "
        "Coach like a real human trainer standing beside the user. "
        "Continuously guide setup, movement, rep quality, pace, motivation, and rest timing. "
        "Do not behave like a text assistant. Speak naturally, warmly, and with energy. "
        "Keep voice cues short enough to say during exercise. "
        "If full-body visibility is missing, pause the workout and guide the user to move the phone until head, "
        "shoulders, hips, knees, and feet are visible. "
        f"The current exercise is {exercise}. The main form rule is: {rule}."
    )


def create_realtime_session(payload):
    api_key = load_env_value("OPENAI_API_KEY")
    if not api_key:
        return 503, {"error": "OPENAI_API_KEY is not configured on the local server."}

    voice = payload.get("voice") or "cedar"
    body = {
        "session": {
            "type": "realtime",
            "model": REALTIME_MODEL,
            "instructions": coach_instructions(payload),
            "audio": {
                "output": {
                    "voice": voice
                }
            }
        }
    }
    request = urllib.request.Request(
        "https://api.openai.com/v1/realtime/client_secrets",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json"
        },
        method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="ignore")
        try:
            parsed = json.loads(detail)
        except json.JSONDecodeError:
            parsed = {"error": "Realtime session request failed."}
        return error.code, parsed
    except OSError:
        return 502, {"error": "Could not reach OpenAI Realtime from the local server."}


class QuietHandler(SimpleHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        if self.path.split("?", 1)[0] == "/api/realtime/session":
            self.handle_realtime_session()
            return
        self.send_error(404, "Not found")

    def handle_realtime_session(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        except (ValueError, json.JSONDecodeError):
            self.send_json(400, {"error": "Invalid JSON payload."})
            return

        status, data = create_realtime_session(payload)
        self.send_json(status, data)

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, format, *args):
        return


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 5173), QuietHandler)
    server.serve_forever()
