#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""iRacing Season Planner — локальный сервер с официальной OAuth 2.0 авторизацией iRacing.

Запуск:
    python3 server.py [порт]        # по умолчанию 8080
    http://127.0.0.1:8080/index.html

Сервер отдаёт статику (index.html, schedule.json, ...) и обслуживает
официальные эндпоинты iRacing OAuth 2.0 / Data API, чтобы браузер не упирался в CORS:

    GET  /api/oauth/status   — состояние входа и последние синхронизированные данные
    GET  /api/oauth/login    — редирект на https://oauth.iracing.com/oauth2/authorize (PKCE)
    GET  /api/oauth/callback — обмен code на токены, синхронизация, возврат в приложение
    POST /api/oauth/sync     — обновить лицензии и купленный контент из Data API
    POST /api/oauth/logout   — удалить локальную сессию

Данные iRacing:
    https://members-ng.iracing.com/data/member/info  -> лицензии, car_packages, track_packages
    https://members-ng.iracing.com/data/car/get      -> car_id / car_name
    https://members-ng.iracing.com/data/track/get    -> track_id / track_name

Конфигурация OAuth-клиента (client_id / client_secret / redirect_uri):
    ./oauth_config.json  или  ~/.config/iracing-planner/oauth_config.json
    (переменные окружения IRACING_CLIENT_ID, IRACING_CLIENT_SECRET, IRACING_REDIRECT_URI имеют приоритет)

Токены хранятся вне каталога сайта: ~/.config/iracing-planner/oauth_session.json (chmod 600).
"""
import base64
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("PORT", "8081"))

CONFIG_DIR = Path(os.environ.get("IRACING_PLANNER_CONFIG", "~/.config/iracing-planner")).expanduser()
CONFIG_DIR.mkdir(parents=True, exist_ok=True)
SESSION_FILE = CONFIG_DIR / "oauth_session.json"

DEFAULT_REDIRECT = f"http://127.0.0.1:{PORT}/api/oauth/callback"
OAUTH_BASE = (os.environ.get("IRACING_OAUTH_BASE") or "https://oauth.iracing.com/oauth2").rstrip("/")
AUTHORIZE_URL = OAUTH_BASE + "/authorize"
TOKEN_URL = OAUTH_BASE + "/token"
DATA_BASE = (os.environ.get("IRACING_DATA_BASE") or "https://members-ng.iracing.com/data").rstrip("/")
USER_AGENT = "iRacingSeasonPlanner/1.0 (local)"

PENDING_STATES = {}
LICENSE_KEYS = ("sports_car", "formula_car", "oval", "dirt_oval", "dirt_road")

# ---------------------------------------------------------------------------
# Schedule auto-sync (iracinghub.com/iracing-schedule -> schedule.json)
# ---------------------------------------------------------------------------
SCHEDULE_FILE = ROOT / "schedule.json"
SCHEDULE_SCRIPT = ROOT / "fetch_schedule.py"
SCHEDULE_TTL = int(os.environ.get("IRACING_PLANNER_SCHEDULE_TTL", "86400"))
SCHEDULE_AUTO = os.environ.get("IRACING_PLANNER_SCHEDULE_AUTO", "1") != "0"
_schedule_lock = threading.Lock()
_schedule_state = {"refreshing": False, "last_error": None, "last_attempt_at": None, "last_success_at": None}


def schedule_status():
    exists = SCHEDULE_FILE.exists()
    age = None
    modified_at = None
    if exists:
        try:
            st = SCHEDULE_FILE.stat()
            age = int(max(0, time.time() - st.st_mtime))
            modified_at = datetime.fromtimestamp(st.st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except OSError:
            exists = False
    stale = (not exists) or (age is not None and age > SCHEDULE_TTL)
    return {
        "ok": True,
        "exists": exists,
        "stale": stale,
        "age_seconds": age,
        "modified_at": modified_at,
        "ttl_seconds": SCHEDULE_TTL,
        "refreshing": _schedule_state["refreshing"],
        "last_error": _schedule_state["last_error"],
        "last_attempt_at": _schedule_state["last_attempt_at"],
        "last_success_at": _schedule_state["last_success_at"],
    }


def _run_schedule_refresh():
    try:
        proc = subprocess.run(
            [sys.executable, str(SCHEDULE_SCRIPT), str(SCHEDULE_FILE)],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=300,
        )
        if proc.returncode != 0:
            tail = (proc.stderr or proc.stdout or "").strip().splitlines()[-3:]
            raise RuntimeError("fetch_schedule.py: " + (" | ".join(tail) or f"exit {proc.returncode}"))
        if not SCHEDULE_FILE.exists():
            raise RuntimeError("schedule.json не создан")
        with _schedule_lock:
            _schedule_state["last_success_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except Exception as exc:
        with _schedule_lock:
            _schedule_state["last_error"] = str(exc)
        sys.stderr.write(f"[schedule] ошибка обновления: {exc}\n")
    finally:
        with _schedule_lock:
            _schedule_state["refreshing"] = False


def start_schedule_refresh(force=True):
    """Запускает обновление расписания в фоне. Возвращает True, если старт состоялся."""
    with _schedule_lock:
        if _schedule_state["refreshing"]:
            return False
        if not force and not schedule_status()["stale"]:
            return False
        _schedule_state["refreshing"] = True
        _schedule_state["last_error"] = None
        _schedule_state["last_attempt_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    t = threading.Thread(target=_run_schedule_refresh, daemon=True)
    t.start()
    return True


def auto_sync_schedule():
    if not SCHEDULE_AUTO:
        return
    if not SCHEDULE_SCRIPT.exists():
        return
    if schedule_status()["stale"]:
        sys.stderr.write("[schedule] schedule.json устарел — запускаю фоновое обновление с iracinghub.com…\n")
        start_schedule_refresh(force=True)


class AuthRequired(Exception):
    pass


# ---------------------------------------------------------------------------
# Config & session storage
# ---------------------------------------------------------------------------
def config_candidates():
    env_path = os.environ.get("IRACING_PLANNER_OAUTH_CONFIG")
    paths = []
    if env_path:
        paths.append(Path(env_path).expanduser())
    paths.extend([ROOT / "oauth_config.json", CONFIG_DIR / "oauth_config.json"])
    return paths


def load_config():
    raw = {}
    for path in config_candidates():
        if path.exists():
            try:
                raw = json.loads(path.read_text(encoding="utf-8")) or {}
                break
            except Exception:
                raw = {}
    client_id = (os.environ.get("IRACING_CLIENT_ID") or raw.get("client_id") or "").strip()
    client_secret = (os.environ.get("IRACING_CLIENT_SECRET") or raw.get("client_secret") or "").strip()
    redirect_uri = (os.environ.get("IRACING_REDIRECT_URI") or raw.get("redirect_uri") or "").strip()
    if not redirect_uri:
        redirect_uri = DEFAULT_REDIRECT
    return {
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
        "scope": (raw.get("scope") or "iracing.auth").strip(),
    }


def load_session():
    if not SESSION_FILE.exists():
        return {}
    try:
        return json.loads(SESSION_FILE.read_text(encoding="utf-8")) or {}
    except Exception:
        return {}


def save_session(session):
    tmp = SESSION_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(session, ensure_ascii=False, indent=1), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, SESSION_FILE)


def clear_session():
    try:
        SESSION_FILE.unlink()
    except FileNotFoundError:
        pass


# ---------------------------------------------------------------------------
# OAuth helpers (Authorization Code + PKCE)
# ---------------------------------------------------------------------------
def pkce_pair():
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def token_request(payload):
    data = urllib.parse.urlencode(payload).encode("utf-8")
    req = urllib.request.Request(
        TOKEN_URL,
        data=data,
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "ignore")[:400]
        detail = body
        try:
            err = json.loads(body)
            detail = err.get("error_description") or err.get("error") or body
        except Exception:
            pass
        raise RuntimeError(f"iRacing OAuth: HTTP {exc.code} — {detail}")


def update_tokens(session, token_data):
    now = time.time()
    session["access_token"] = token_data.get("access_token")
    session["token_type"] = token_data.get("token_type", "Bearer")
    session["scope"] = token_data.get("scope")
    session["expires_at"] = now + int(token_data.get("expires_in") or 600)
    if token_data.get("refresh_token"):
        session["refresh_token"] = token_data["refresh_token"]
        session["refresh_expires_at"] = now + int(token_data.get("refresh_token_expires_in") or 7 * 24 * 3600)
    return session


def ensure_access_token(session, force_refresh=False):
    cfg = load_config()
    now = time.time()
    if not force_refresh and session.get("access_token") and session.get("expires_at", 0) > now + 30:
        return session["access_token"]
    refresh_token = session.get("refresh_token")
    if not refresh_token:
        raise AuthRequired("Требуется вход через iRacing")
    if session.get("refresh_expires_at") and session["refresh_expires_at"] < now:
        raise AuthRequired("Сессия iRacing истекла — войдите снова")
    payload = {
        "grant_type": "refresh_token",
        "client_id": cfg["client_id"],
        "refresh_token": refresh_token,
    }
    if cfg["client_secret"]:
        payload["client_secret"] = cfg["client_secret"]
    try:
        token_data = token_request(payload)
    except RuntimeError as exc:
        raise AuthRequired(str(exc))
    update_tokens(session, token_data)
    return session["access_token"]


# ---------------------------------------------------------------------------
# iRacing Data API
# ---------------------------------------------------------------------------
def api_get(path, session):
    url = DATA_BASE + path

    def request(token):
        req = urllib.request.Request(
            url,
            headers={
                "Authorization": "Bearer " + token,
                "Accept": "application/json",
                "User-Agent": USER_AGENT,
            },
        )
        return urllib.request.urlopen(req, timeout=40)

    token = ensure_access_token(session)
    try:
        with request(token) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code != 401:
            raise RuntimeError(f"iRacing Data API {path}: HTTP {exc.code}")
        token = ensure_access_token(session, force_refresh=True)
        try:
            with request(token) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc2:
            if exc2.code == 401:
                raise AuthRequired("iRacing отклонил токен — войдите снова")
            raise RuntimeError(f"iRacing Data API {path}: HTTP {exc2.code}")
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Нет связи с iRacing Data API: {exc.reason}")

    # members-ng обычно отдаёт {"link": "https://..."} — скачиваем полезную нагрузку по ссылке
    link = None
    if isinstance(payload, dict):
        link = payload.get("link") or payload.get("data_url")
    if link:
        try:
            with urllib.request.urlopen(link, timeout=90) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            raise RuntimeError(f"Не удалось загрузить данные по ссылке iRacing: {exc}")
    return payload


def map_license_class(info):
    """iRacing license -> один из классов приложения: Rookie, D, C, B, A, Pro."""
    group = str(info.get("group_name") or "").strip().lower()
    if group.startswith("rookie"):
        return "Rookie"
    match = re.match(r"class\s+([a-d])\b", group)
    if match:
        return match.group(1).upper()
    if "pro" in group:
        return "Pro"
    group_id = info.get("group_id")
    if isinstance(group_id, (int, float)):
        by_id = {1: "Rookie", 2: "D", 3: "C", 4: "B", 5: "A"}
        if int(group_id) in by_id:
            return by_id[int(group_id)]
        if group_id >= 6:
            return "Pro"
    level = info.get("license_level")
    if isinstance(level, (int, float)):
        if level <= 4:
            return "Rookie"
        if level <= 8:
            return "D"
        if level <= 12:
            return "C"
        if level <= 16:
            return "B"
        if level <= 20:
            return "A"
        return "Pro"
    return "Rookie"


def package_ownership(info, cars, tracks):
    car_ids, car_pkg_ids = set(), set()
    track_ids, track_pkg_ids = set(), set()

    for pkg in info.get("car_packages") or []:
        if not isinstance(pkg, dict):
            continue
        if pkg.get("package_id") is not None:
            car_pkg_ids.add(pkg["package_id"])
        car_ids.update(pkg.get("content_ids") or [])

    for pkg in info.get("track_packages") or []:
        if not isinstance(pkg, dict):
            continue
        if pkg.get("package_id") is not None:
            track_pkg_ids.add(pkg["package_id"])
        track_ids.update(pkg.get("content_ids") or [])

    other_ids = set(info.get("other_owned_packages") or [])
    car_pkg_ids |= other_ids
    track_pkg_ids |= other_ids

    if isinstance(cars, dict):
        cars = cars.get("cars") or []
    if isinstance(tracks, dict):
        tracks = tracks.get("tracks") or []

    owned_cars = sorted({
        car.get("car_name")
        for car in cars
        if isinstance(car, dict) and car.get("car_name")
        and (car.get("car_id") in car_ids or car.get("package_id") in car_pkg_ids)
    })
    owned_tracks = sorted({
        track.get("track_name")
        for track in tracks
        if isinstance(track, dict) and track.get("track_name")
        and (track.get("track_id") in track_ids or track.get("package_id") in track_pkg_ids)
    })
    return owned_cars, owned_tracks


def sync_profile(session):
    """Запрашивает /member/info, /car/get, /track/get и обновляет сессию."""
    info = api_get("/member/info", session)
    if not isinstance(info, dict):
        raise RuntimeError("Неожиданный ответ /data/member/info")
    cars = api_get("/car/get", session)
    tracks = api_get("/track/get", session)

    raw_licenses = info.get("licenses") or {}
    licenses, details = {}, {}
    for key in LICENSE_KEYS:
        item = raw_licenses.get(key) if isinstance(raw_licenses, dict) else None
        if isinstance(item, dict):
            licenses[key] = map_license_class(item)
            details[key] = {
                "group_name": item.get("group_name"),
                "category_name": item.get("category_name"),
                "safety_rating": item.get("safety_rating"),
                "irating": item.get("irating"),
            }

    owned_cars, owned_tracks = package_ownership(info, cars, tracks)

    session["member"] = {
        "cust_id": info.get("cust_id"),
        "display_name": info.get("display_name"),
        "member_since": info.get("member_since"),
    }
    session["licenses"] = licenses
    session["license_details"] = details
    session["owned_cars"] = owned_cars
    session["owned_tracks"] = owned_tracks
    session["synced_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return session


def public_status():
    cfg = load_config()
    session = load_session()
    authenticated = bool(session.get("access_token") or session.get("refresh_token"))
    return {
        "server": True,
        "configured": bool(cfg["client_id"]),
        "redirect_uri": cfg["redirect_uri"],
        "config_paths": [str(p) for p in config_candidates()],
        "authenticated": authenticated,
        "member": session.get("member"),
        "synced_at": session.get("synced_at"),
        "licenses": session.get("licenses"),
        "license_details": session.get("license_details"),
        "owned_cars": session.get("owned_cars"),
        "owned_tracks": session.get("owned_tracks"),
    }


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------
class Handler(SimpleHTTPRequestHandler):
    server_version = "iRacingPlanner/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    # Статика не должна кэшироваться браузером надолго: иначе после правок
    # js/css браузер смешивает старые и новые модули и падает с ошибкой импорта.
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    # --- helpers ---
    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def redirect(self, location):
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    # --- routing ---
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/oauth/"):
            return self.handle_api_get(path, urllib.parse.parse_qs(parsed.query))
        if path == "/api/schedule/status":
            return self.send_json(200, schedule_status())
        # не отдаём конфиг с секретами и служебные файлы
        if path == "/oauth_config.json" or path.startswith("/.") or "/.git" in path:
            return self.send_error(404)
        if path in ("", "/"):
            self.path = "/index.html"
        elif path == "/index.html" and parsed.query:
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path == "/api/oauth/sync":
            return self.handle_sync()
        if path == "/api/schedule/refresh":
            started = start_schedule_refresh(force=True)
            status = schedule_status()
            status["started"] = started
            return self.send_json(202 if started or status["refreshing"] else 200, status)
        if path == "/api/oauth/logout":
            clear_session()
            return self.send_json(200, {"ok": True})
        return self.send_json(404, {"ok": False, "error": "Not found"})

    def handle_api_get(self, path, query):
        if path == "/api/oauth/status":
            return self.send_json(200, public_status())
        if path == "/api/oauth/login":
            return self.handle_login()
        if path == "/api/oauth/callback":
            return self.handle_callback(query)
        return self.send_json(404, {"ok": False, "error": "Not found"})

    def handle_login(self):
        cfg = load_config()
        if not cfg["client_id"]:
            msg = urllib.parse.quote("OAuth-клиент iRacing не настроен: укажите client_id в oauth_config.json")
            return self.redirect("/?oauth=error&msg=" + msg)
        verifier, challenge = pkce_pair()
        state = secrets.token_urlsafe(32)
        now = time.time()
        # чистим старые состояния
        for key in [k for k, v in PENDING_STATES.items() if now - v["created"] > 900]:
            PENDING_STATES.pop(key, None)
        PENDING_STATES[state] = {"verifier": verifier, "created": now}
        params = {
            "client_id": cfg["client_id"],
            "redirect_uri": cfg["redirect_uri"],
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": state,
            "scope": cfg["scope"],
        }
        return self.redirect(AUTHORIZE_URL + "?" + urllib.parse.urlencode(params))

    def handle_callback(self, query):
        state = (query.get("state") or [""])[0]
        code = (query.get("code") or [""])[0]
        error = (query.get("error") or [""])[0]
        if error:
            desc = (query.get("error_description") or [""])[0]
            msg = urllib.parse.quote((error + " " + desc).strip())
            return self.redirect("/?oauth=error&msg=" + msg)
        pending = PENDING_STATES.pop(state, None)
        if not pending or time.time() - pending["created"] > 900:
            msg = urllib.parse.quote("Сессия входа устарела — попробуйте войти снова")
            return self.redirect("/?oauth=error&msg=" + msg)
        if not code:
            msg = urllib.parse.quote("iRacing не вернул код авторизации")
            return self.redirect("/?oauth=error&msg=" + msg)

        cfg = load_config()
        payload = {
            "grant_type": "authorization_code",
            "client_id": cfg["client_id"],
            "code": code,
            "redirect_uri": cfg["redirect_uri"],
            "code_verifier": pending["verifier"],
        }
        if cfg["client_secret"]:
            payload["client_secret"] = cfg["client_secret"]
        try:
            token_data = token_request(payload)
            session = update_tokens({}, token_data)
            session = sync_profile(session)
            save_session(session)
        except Exception as exc:
            msg = urllib.parse.quote(str(exc))
            return self.redirect("/?oauth=error&msg=" + msg)
        return self.redirect("/?oauth=ok")

    def handle_sync(self):
        session = load_session()
        if not (session.get("access_token") or session.get("refresh_token")):
            return self.send_json(401, {"ok": False, "code": "auth_required", "error": "Требуется вход через iRacing"})
        try:
            session = sync_profile(session)
            save_session(session)
        except AuthRequired as exc:
            return self.send_json(401, {"ok": False, "code": "auth_required", "error": str(exc)})
        except Exception as exc:
            return self.send_json(500, {"ok": False, "error": str(exc)})
        status = public_status()
        status["ok"] = True
        return self.send_json(200, status)


def main():
    if not (ROOT / "index.html").exists():
        print("Не найден index.html рядом с server.py", file=sys.stderr)
        sys.exit(1)
    cfg = load_config()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=str(ROOT)))
    print(f"iRacing Season Planner: http://127.0.0.1:{PORT}/index.html")
    print(f"OAuth-клиент iRacing: {'настроен (client_id ' + cfg['client_id'][:6] + '…)' if cfg['client_id'] else 'НЕ настроен — registration paused; добавьте client_id в oauth_config.json'}")
    print(f"Redirect URI: {cfg['redirect_uri']}")
    print(f"Сессия хранится в: {SESSION_FILE}")
    # print(f"Расписание: {SCHEDULE_FILE} (автообновление с iracinghub.com: {'вкл' if SCHEDULE_AUTO else 'выкл'}, TTL {SCHEDULE_TTL // 3600} ч)")
    # auto_sync_schedule()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановлено")


if __name__ == "__main__":
    main()
