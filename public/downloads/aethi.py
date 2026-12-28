import ctypes
import ctypes.wintypes as wintypes
import hashlib
import hmac
import json
import os
import sqlite3
import string
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple

FILE_ATTRIBUTE_HIDDEN = 0x02
AETHI_VERSION = "1.0.0"
MIN_CONFIDENCE = 0.85
MAX_SAFE_RETRIES = 1
CONFIRM_REQUIRED_ACTIONS = {
    "fs_delete_trash", "send_action", "destructive_confirm",
    "password_input", "payment", "publish", "overwrite", "permission_change",
}
DEFAULT_CAPABILITIES = [
    "sleep", "env_scan", "file_list",
    "fs_list", "fs_read", "fs_write", "fs_mkdir", "fs_move", "fs_copy", "fs_delete_trash",
    "ui_semantic_map", "ui_match_semantic", "media_transcode", "video_render",
]
import contextlib


# ==============================================================================
# 1. WINDOWS DPAPI SECRET HELPER (WITH SAFE FALLBACK)
# ==============================================================================
class _DATA_BLOB(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_byte))]


def dpapi_protect(plain_bytes: bytes) -> bytes:
    if os.name != "nt" or not plain_bytes:
        return plain_bytes
    in_buf = (ctypes.c_byte * len(plain_bytes))(*plain_bytes)
    in_blob = _DATA_BLOB(len(plain_bytes), in_buf)
    out_blob = _DATA_BLOB()
    ok = ctypes.windll.crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        "AethiSecret",
        None,
        None,
        None,
        0,
        ctypes.byref(out_blob),
    )
    if not ok or not out_blob.pbData:
        raise RuntimeError("Windows DPAPI protection failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out_blob.pbData)


def dpapi_unprotect(cipher_bytes: bytes) -> bytes:
    if os.name != "nt" or not cipher_bytes:
        return cipher_bytes
    in_buf = (ctypes.c_byte * len(cipher_bytes))(*cipher_bytes)
    in_blob = _DATA_BLOB(len(cipher_bytes), in_buf)
    out_blob = _DATA_BLOB()
    ok = ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        None,
        None,
        None,
        0,
        ctypes.byref(out_blob),
    )
    if not ok or not out_blob.pbData:
        raise RuntimeError("Windows DPAPI decryption failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out_blob.pbData)


# ==============================================================================
# 2. HIDDEN STORAGE (NON-OS PARTITION FIRST, OS DRIVE FALLBACK ONLY)
# ==============================================================================
def _is_writable_dir(path: str) -> bool:
    try:
        os.makedirs(path, exist_ok=True)
        probe = os.path.join(path, ".aethi_probe")
        with open(probe, "w", encoding="utf-8") as f:
            f.write("1")
        os.remove(probe)
        return True
    except Exception:
        return False


def _hide_path_windows(path: str) -> None:
    if os.name != "nt":
        return
    try:
        attrs = ctypes.windll.kernel32.GetFileAttributesW(path)
        if attrs != -1 and not (attrs & FILE_ATTRIBUTE_HIDDEN):
            ctypes.windll.kernel32.SetFileAttributesW(path, attrs | FILE_ATTRIBUTE_HIDDEN)
    except Exception:
        pass


def get_storage_dir() -> str:
    base = os.getenv("AETHI_DATA_DIR") or os.path.join(os.getenv("LOCALAPPDATA") or os.path.expanduser("~"), "AethexFlow", "Aethi")
    os.makedirs(base, exist_ok=True)
    return base

# ==============================================================================
# 3. LOCAL SQLITE CHAT & STATE STORE (THREAD MESSAGES ON-DEMAND)
# ==============================================================================
class LocalChatStore:
    def __init__(self, storage_dir: str):
        self.db_path = os.path.join(storage_dir, "aethi_chat.db")
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        conn = self._connect()
        try:
            cur = conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute("PRAGMA synchronous=NORMAL;")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_threads (
                    thread_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    thread_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    FOREIGN KEY (thread_id) REFERENCES chat_threads(thread_id)
                );
                """
            )
            cur.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_chat_messages_thread
                ON chat_messages(thread_id, id);
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS local_meta (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL
                );
                """
            )
            conn.commit()
        finally:
            conn.close()

    def set_meta(self, key: str, value: str) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO local_meta (k, v) VALUES (?1, ?2)
                ON CONFLICT(k) DO UPDATE SET v = excluded.v;
                """,
                (key, value),
            )
            conn.commit()
        finally:
            conn.close()

    def get_meta(self, key: str) -> Optional[str]:
        conn = self._connect()
        try:
            row = conn.execute("SELECT v FROM local_meta WHERE k = ?1", (key,)).fetchone()
            return str(row["v"]) if row else None
        finally:
            conn.close()

    def save_message(self, thread_id: str, role: str, content: str, title: Optional[str] = None) -> None:
        now = int(time.time())
        conn = self._connect()
        try:
            cur = conn.cursor()
            existing = cur.execute(
                "SELECT thread_id FROM chat_threads WHERE thread_id = ?1",
                (thread_id,),
            ).fetchone()
            if not existing:
                first_line = content.strip().splitlines()[0] if content.strip() else "New Chat"
                default_title = (title or first_line)[:120]
                cur.execute(
                    """
                    INSERT INTO chat_threads (thread_id, title, created_at, updated_at)
                    VALUES (?1, ?2, ?3, ?3);
                    """,
                    (thread_id, default_title, now),
                )
            else:
                if title:
                    cur.execute(
                        "UPDATE chat_threads SET title = ?1, updated_at = ?2 WHERE thread_id = ?3",
                        (title.strip()[:120], now, thread_id),
                    )
                else:
                    cur.execute(
                        "UPDATE chat_threads SET updated_at = ?1 WHERE thread_id = ?2",
                        (now, thread_id),
                    )

            cur.execute(
                """
                INSERT INTO chat_messages (thread_id, role, content, created_at)
                VALUES (?1, ?2, ?3, ?4);
                """,
                (thread_id, role, content, now),
            )
            conn.commit()
        finally:
            conn.close()

    def get_thread_messages(self, thread_id: str, limit: int = 200) -> List[Dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 1000))
        conn = self._connect()
        try:
            rows = conn.execute(
                """
                SELECT id, thread_id, role, content, created_at
                FROM chat_messages
                WHERE thread_id = ?1
                ORDER BY id ASC
                LIMIT ?2;
                """,
                (thread_id, safe_limit),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


# ==============================================================================
# 4. LOCAL-ONLY RESOLVER & ON-DEMAND TOOLING
# ==============================================================================
class LocalResolver:
    def __init__(self, storage_dir: str):
        self.storage_dir = storage_dir
        self.bin_dir = os.path.join(storage_dir, "bin")
        self._app_cache: Dict[str, str] = {}
        self._gui_loaded = False
        self._pyautogui = None

    def _ensure_gui(self):
        if not self._gui_loaded:
            import pyautogui
            pyautogui.FAILSAFE = True
            self._pyautogui = pyautogui
            self._gui_loaded = True
        return self._pyautogui

    def find_app(self, name: str) -> Optional[str]:
        key = (name or "").strip().lower()
        if not key:
            return None
        if key in self._app_cache:
            return self._app_cache[key]

        aliases = {
            "browser": ["chrome.exe", "msedge.exe", "firefox.exe", "brave.exe"],
            "chrome": ["chrome.exe"],
            "edge": ["msedge.exe"],
            "notepad": ["notepad.exe"],
            "explorer": ["explorer.exe"],
            "cmd": ["cmd.exe"],
            "powershell": ["powershell.exe"],
        }
        candidates = aliases.get(key, [key if key.endswith(".exe") else f"{key}.exe"])

        search_roots = [
            os.environ.get("ProgramFiles", r"C:\Program Files"),
            os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs"),
            os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32"),
        ]

        for root in search_roots:
            if not root or not os.path.isdir(root):
                continue
            for current_root, _, files in os.walk(root):
                depth = current_root.replace(root, "").count(os.sep)
                if depth > 3:
                    continue
                lower_files = {f.lower(): f for f in files}
                for cand in candidates:
                    if cand.lower() in lower_files:
                        full_path = os.path.join(current_root, lower_files[cand.lower()])
                        self._app_cache[key] = full_path
                        return full_path
        return None

    def resolve_ffmpeg(self) -> Optional[str]:
        local_ff = os.path.join(self.bin_dir, "ffmpeg.exe")
        if os.path.isfile(local_ff):
            return local_ff
        for p in os.environ.get("PATH", "").split(os.pathsep):
            cand = os.path.join(p.strip(), "ffmpeg.exe")
            if os.path.isfile(cand):
                return cand
        return None


# ==============================================================================
# 5. RESILIENT TASK EXECUTION ENGINE (NO ARTIFICIAL LIMITS)
# ==============================================================================
class AethiExecutor:
    def __init__(
        self,
        resolver: LocalResolver,
        repair_callback: Optional[Callable[[Dict[str, Any], str], List[Dict[str, Any]]]] = None,
    ):
        self.resolver = resolver
        self.repair_callback = repair_callback

    def _run_step(self, step: Dict[str, Any]) -> bool:
        action = (step.get("action") or "").strip().lower()

        if action == "open_app":
            target = step.get("target", "")
            exe_path = self.resolver.find_app(target)
            if not exe_path:
                return False
            subprocess.Popen([exe_path], shell=False)
            time.sleep(0.8)
            return True

        if action == "run_cmd":
            args = step.get("args", [])
            cmd_str = step.get("command", "")
            if isinstance(args, list) and args:
                res = subprocess.run([str(a) for a in args], capture_output=True, text=True, timeout=300)
                return res.returncode == 0
            if cmd_str:
                raise ValueError("Use an explicit executable argv array; shell strings are disabled")
            return False

        if action == "click":
            gui = self.resolver._ensure_gui()
            gui.click(x=int(step["x"]), y=int(step["y"]))
            return True

        if action == "type_text":
            gui = self.resolver._ensure_gui()
            gui.write(str(step.get("text", "")), interval=float(step.get("interval", 0.015)))
            return True

        if action == "hotkey":
            gui = self.resolver._ensure_gui()
            keys = step.get("keys", [])
            if not isinstance(keys, list) or not keys:
                return False
            gui.hotkey(*[str(k) for k in keys])
            return True

        if action == "sleep":
            time.sleep(max(0.05, float(step.get("seconds", 0.5))))
            return True

        if action == "ffmpeg":
            ff_bin = self.resolver.resolve_ffmpeg()
            args = step.get("args", [])
            if not ff_bin or not isinstance(args, list) or not args:
                return False
            res = subprocess.run([ff_bin] + [str(a) for a in args], capture_output=True, text=True, timeout=1800)
            return res.returncode == 0

        return False

    def _verify_step(self, step: Dict[str, Any]) -> bool:
        expect_path = step.get("expect_path")
        if expect_path:
            return os.path.exists(str(expect_path))
        return True

    def run_task(self, steps: List[Dict[str, Any]]) -> Dict[str, Any]:
        completed = 0
        for step in steps:
            try:
                if not self._run_step(step) or not self._verify_step(step):
                    return {"ok": False, "completed": completed, "error": "step_failed", "failed_step": step}
            except Exception as exc:
                return {"ok": False, "completed": completed, "error": str(exc)}
            completed += 1
        return {"ok": True, "completed": completed}

# ==============================================================================
# 6. SIGNATURE + NONCE REPLAY VERIFICATION & OUTBOUND HUB
# ==============================================================================
import argparse
import base64
import getpass
import pathlib
import urllib.parse
import tempfile
import shutil
import socket

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, "Redirect blocked; configure the final HTTPS website URL", headers, fp)

def request_json(url, payload, headers=None, timeout=120):
    req=urllib.request.Request(url,data=json.dumps(payload,ensure_ascii=False).encode(),headers={"Content-Type":"application/json",**(headers or {})},method="POST")
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=timeout) as r:
        return json.loads(r.read())

def render_timeline_bundle(bundle,output,ffmpeg=None):
    """Render a site-exported timeline on this device, including its real audio and text.
    No media files are sent to the website. The archive is treated as untrusted input.
    """
    import zipfile, math
    bundle=pathlib.Path(bundle).resolve();output=pathlib.Path(output).resolve()
    ffmpeg=ffmpeg or shutil.which("ffmpeg")
    if not ffmpeg:raise RuntimeError("FFmpeg is required")
    ffprobe=shutil.which("ffprobe") or str(pathlib.Path(ffmpeg).with_name("ffprobe.exe" if os.name=="nt" else "ffprobe"))
    if output.exists():raise ValueError("Output already exists")
    if output.suffix.lower()!=".mp4":raise ValueError("Output must be an MP4 file")
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="aethi-render-") as folder:
        root=pathlib.Path(folder).resolve()
        with zipfile.ZipFile(bundle) as z:
            names=set()
            for entry in z.infolist():
                name=entry.filename
                if name in names:raise ValueError("Duplicate ZIP member")
                names.add(name)
                part=pathlib.PurePosixPath(name)
                if part.is_absolute() or ".." in part.parts or "\\" in name or ":" in name or (entry.external_attr>>16)&0o170000==0o120000:raise ValueError("Unsafe ZIP member")
                if entry.is_dir():continue
                target=root.joinpath(*part.parts);target.parent.mkdir(parents=True,exist_ok=True)
                with z.open(entry) as src, target.open("wb") as dest:shutil.copyfileobj(src,dest,1024*1024)
        doc=json.loads((root/"timeline.json").read_text(encoding="utf-8"))
        w,h=map(int,doc["aspect"].split("x"))
        if (w,h) not in [(1080,1920),(1920,1080),(1080,1080),(640,360)]:raise ValueError("Unsupported canvas dimensions")
        fps=24
        clips=doc["clips"];assets={a["id"]:a for a in doc["assets"]}
        def finite(value):
            n=float(value)
            if not math.isfinite(n) or n<0:raise ValueError("Invalid timeline timestamp")
            return n
        def fmt(n):return f"{n:.6f}"
        total=max((finite(c["startSec"])+finite(c["durationSec"]) for c in clips),default=0)
        if total<=0:raise ValueError("Timeline is empty")
        argv=[ffmpeg,"-hide_banner","-loglevel","error","-nostdin","-n","-filter_complex_threads","1","-f","lavfi","-i",f"color=c=0x151926:s={w}x{h}:r={fps}:d={fmt(total)}"]
        graph=["[0:v]format=yuv420p[vbase]"];video="vbase";audio=[];counter=0;captions=[]
        def ts(x):
            ticks=int(round(x*100));hr,ticks=divmod(ticks,360000);mi,ticks=divmod(ticks,6000);sec,cs=divmod(ticks,100);return f"{hr}:{mi:02}:{sec:02}.{cs:02}"
        def color(value):
            raw=str(value or "#ffffff").lstrip("#")
            if len(raw)!=6 or any(c not in "0123456789abcdefABCDEF" for c in raw):raw="ffffff"
            return "&H00"+raw[4:6]+raw[2:4]+raw[0:2]
        for i,c in enumerate(clips):
            start=finite(c["startSec"]);dur=finite(c["durationSec"]);trim=finite(c.get("trimStartSec",0));end=start+dur
            if not dur:continue
            track=c["track"]
            if track=="text":
                text=str(c.get("textContent") or c.get("name") or "").replace("\\","／").replace("{","｛").replace("}","｝").replace("\r","").replace("\n",r"\N")
                fs=max(10,min(300,int(c.get("fontSize") or 44)));captions.append("Dialogue: 0,"+ts(start)+","+ts(end)+",Default,,0,0,0,,{\\fs"+str(fs)+"\\c"+color(c.get("textColor"))+"&}"+text);continue
            a=assets.get(c.get("assetId"))
            if not a:raise ValueError("Missing asset for clip "+str(c.get("name")))
            file=(root/a["file"]).resolve()
            if root not in file.parents or not file.is_file():raise ValueError("Missing or out-of-bundle asset")
            if a["kind"]=="image":
                argv+=["-loop","1","-framerate",str(fps),"-protocol_whitelist","file,pipe","-i",str(file)]
            else:argv+=["-protocol_whitelist","file,pipe","-i",str(file)]
            counter+=1;idx=counter
            if track=="video":
                if a["kind"] not in ("image","video"):raise ValueError("Video track requires image or video")
                alpha=float(c.get("opacity",1))
                if not math.isfinite(alpha) or not 0<=alpha<=1:raise ValueError("Invalid opacity")
                graph.append(f"[{idx}:v]trim=start={fmt(0 if a['kind']=='image' else trim)}:duration={fmt(dur)},setpts=PTS-STARTPTS+{fmt(start)}/TB,fps={fps},scale={w}:{h}:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa={alpha},setsar=1[vc{i}]")
                graph.append(f"[{video}][vc{i}]overlay=(W-w)/2:(H-h)/2:eof_action=pass:enable='between(t,{fmt(start)},{fmt(end)})'[vo{i}]")
                video=f"vo{i}"
            if track in ("audio","video") and not c.get("muted") and a["kind"] in ("audio","video"):
                probe=subprocess.run([ffprobe,"-v","error","-select_streams","a:0","-show_entries","stream=index","-of","csv=p=0","-protocol_whitelist","file,pipe",str(file)],capture_output=True,text=True,timeout=30)
                if probe.returncode:raise RuntimeError("FFprobe could not analyze "+a["file"])
                if probe.stdout.strip():
                    delay=int(round(start*1000));graph.append(f"[{idx}:a]atrim=start={fmt(trim)}:duration={fmt(dur)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,adelay={delay}|{delay},apad=whole_dur={fmt(total)}[au{i}]");audio.append(f"[au{i}]")
                elif track=="audio":raise ValueError("Audio track has no audio stream")
        if captions:
            ass=root/"captions.ass";ass.write_text("[Script Info]\nScriptType: v4.00+\nPlayResX: "+str(w)+"\nPlayResY: "+str(h)+"\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,44,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,3,4,0,2,40,40,"+str(int(h*.18))+",1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"+"\n".join(captions)+"\n",encoding="utf-8")
            graph.append(f"[{video}]subtitles=filename=captions.ass[vtext]");video="vtext"
        if audio:
            graph.append("".join(audio)+f"amix=inputs={len(audio)}:duration=longest:normalize=1,atrim=duration={fmt(total)}[mix]")
        else:
            graph.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={fmt(total)}[mix]")
        argv+=["-filter_complex",";".join(graph),"-map","["+video+"]","-map","[mix]","-t",fmt(total),"-r",str(fps),"-c:v","libx264","-pix_fmt","yuv420p","-preset","medium","-crf","19","-c:a","aac","-b:a","192k","-movflags","+faststart",str(output)]
        try:subprocess.run(argv,cwd=root,check=True,timeout=7200,capture_output=True)
        except subprocess.CalledProcessError as err:
            if output.exists():output.unlink()
            raise RuntimeError("FFmpeg render failed: "+err.stderr.decode(errors="replace")[-2000:]) from err
    return {"output":str(output),"bytes":output.stat().st_size,"duration":total,"audioTracks":len(audio)}


class Agent:
    def __init__(self, cfg, token):
        self.cfg=cfg
        self.token=token
        self.device=cfg["device_id"]
        self.base=cfg["url"].rstrip("/")
        self.storage=os.path.join(get_storage_dir(),self.device)
        os.makedirs(self.storage,exist_ok=True)
        self.db=os.path.join(self.storage,"journal.sqlite3")
        with contextlib.closing(sqlite3.connect(self.db)) as c:
            c.execute("CREATE TABLE IF NOT EXISTS journal(id TEXT PRIMARY KEY, result TEXT, reported INTEGER DEFAULT 0)")
            c.execute("UPDATE journal SET result=? WHERE result IS NULL",(json.dumps({"ok":False,"error":"Agent interrupted; verify task state before retrying"}),));c.commit()
        self.chat=LocalChatStore(self.storage)
        self.executor=AethiExecutor(LocalResolver(self.storage))
        self.allow=set(cfg.get("allow",["sleep","env_scan"]))
        self.stop=threading.Event()
        self.active_command=None
        self.ram_dataset={"uiDataset":[],"recipes":[],"errorPatterns":[],"datasetVersion":0}
        self.on_status=None
        self.on_log=None
        validate_config(cfg)

    def post(self,path,payload):
        return request_json(self.base+path,payload,{"Authorization":"Bearer "+self.token,"X-Aethi-Device":self.device},180 if path=="/aethi/infer" else 30)
    def capabilities(self):
        return sorted(self.allow | {"chat_save","chat_get_thread","chat","vision","translate","plan","stt","workflow","bot"})
    def verify(self, envelope):
        wire=envelope["wire"]
        expected=hmac.new(hashlib.sha256(self.token.encode()).hexdigest().encode(),wire.encode(),hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected,envelope.get("sig","")): raise ValueError("Invalid signature")
        cmd=json.loads(wire)
        if cmd.get("device")!=self.device or abs(time.time()-cmd.get("ts",0))>120:raise ValueError("Wrong device or stale command")
        return cmd
    def llm(self, messages):
        if not self.active_command: raise RuntimeError("Website inference requires an active signed command")
        result=self.post("/aethi/infer",{"command_id":self.active_command,"messages":messages})
        out=result.get("text","")
        if not isinstance(out,str) or not out.strip():raise RuntimeError("Website returned no model output")
        return out
    def _emit_status(self, state, detail=""):
        if callable(self.on_status):
            try: self.on_status(state, detail)
            except Exception: pass
    def _emit_log(self, msg):
        if callable(self.on_log):
            try: self.on_log(msg)
            except Exception: pass
    def sync_dataset(self):
        """Fetch D1 Semantic Tree, dynamic recipes & error patterns strictly into RAM (no disk dump)."""
        data=self.post("/aethi/dataset",{})
        if isinstance(data,dict) and data.get("ok"):
            self.ram_dataset={
                "uiDataset":data.get("uiDataset",[]),
                "recipes":data.get("recipes",[]),
                "errorPatterns":data.get("errorPatterns",[]),
                "datasetVersion":data.get("datasetVersion",0),
            }
            self._emit_log(f"D1 dataset synced in RAM (v{self.ram_dataset['datasetVersion']}: {len(self.ram_dataset['uiDataset'])} UI rules, {len(self.ram_dataset['recipes'])} recipes)")
        return self.ram_dataset
    def check_for_update(self):
        """Check current release manifest from website without altering local files."""
        with urllib.request.build_opener(NoRedirect()).open(self.base+"/api/v1/aethi/releases/current",timeout=15) as r:
            info=json.loads(r.read())
        latest=str(info.get("version") or AETHI_VERSION)
        has_update=latest!=AETHI_VERSION and tuple(int(x) for x in latest.split(".") if x.isdigit())>tuple(int(x) for x in AETHI_VERSION.split("."))
        return {"ok":True,"current":AETHI_VERSION,"latest":latest,"updateAvailable":has_update,"sha256":info.get("sha256",""),"changelog":info.get("changelog",""),"url":info.get("url","/downloads/aethi.py")}
    def match_semantic(self, candidates, role_hint=""):
        """Semantic DOM/ARIA/UIA matcher with confidence gate (zero pixel/visual guessing)."""
        hint=str(role_hint or "").strip().lower()
        rules=[r for r in self.ram_dataset.get("uiDataset",[]) if not hint or r.get("semanticRole","").lower()==hint]
        matches=[]
        for idx,item in enumerate(candidates or []):
            text=" ".join(str(item.get(k,"")) for k in ("role","controlType","name","ariaLabel","placeholder","label","id")).lower()
            best_score=0.0;best_rule=None
            for rule in rules:
                aliases=[str(a).lower() for a in rule.get("labelAliases",[])]
                role_name=str(rule.get("semanticRole","")).lower()
                if role_name and role_name in text:
                    score=float(rule.get("confidence",0.9))
                elif any(a and a in text for a in aliases):
                    score=min(0.95,float(rule.get("confidence",0.9))*0.95)
                else:
                    continue
                if score>best_score:
                    best_score=score;best_rule=rule
            if best_rule and best_score>=MIN_CONFIDENCE:
                matches.append({"index":idx,"item":item,"role":best_rule.get("semanticRole"),"riskTier":best_rule.get("riskTier","safe"),"score":round(best_score,3)})
        if len(matches)==0:
            return {"ok":False,"paused":True,"reason":"no_confident_match","matches":[]}
        if len(matches)>1:
            return {"ok":False,"paused":True,"reason":"multiple_matches","matches":matches}
        m=matches[0]
        needs_confirm=m["riskTier"]=="confirm_required"
        return {"ok":True,"match":m,"requireUserConfirm":needs_confirm}
    def execute(self, cmd):
        kind,p=cmd["kind"],cmd["payload"]
        self.active_command=cmd.get("id")
        if kind=="plan":
            allowed=sorted(self.allow-{"run_cmd","ffmpeg"})
            text=self.llm([{"role":"system","content":"Return only JSON: {\"steps\":[{\"action\":\"sleep\",\"seconds\":1}]}. Allowed actions: "+", ".join(allowed)+". env_scan has no args; file_list has path (workspace-relative); media_transcode has input, output, preset=720p or 1080p. Do not invent unsupported actions."},{"role":"user","content":str(p.get("instruction",""))}])
            clean=text.strip()
            if clean.startswith("```"):clean=clean.split("\n",1)[-1].rsplit("```",1)[0]
            plan=json.loads(clean)
            steps=plan.get("steps")
            if not isinstance(steps,list) or not steps or any(not isinstance(x,dict) or x.get("action") not in allowed for x in steps):raise ValueError("Model did not return a valid supported step plan")
            return {"ok":True,"steps":steps}
        if kind=="task":
            steps=p.get("steps",[])
            if not isinstance(steps,list) or not steps:raise ValueError("Provide a nonempty steps array")
            completed=[]
            for step in steps:
                action=step.get("action")
                if action not in self.allow:raise ValueError("Action not enabled in desktop configuration: "+str(action))
                if action=="env_scan":
                    completed.append({"action":action,"os":sys.platform,"python":sys.version.split()[0],"ffmpeg":bool(self.executor.resolver.resolve_ffmpeg()),"ai_route":"authenticated website"})
                elif action in CONFIRM_REQUIRED_ACTIONS and not step.get("user_confirmed"):
                    return {"ok":False,"paused":True,"completed":len(completed),"results":completed,"error":"confirmation_required","action":action}
                elif action in ("file_list","fs_list","fs_read","fs_write","fs_mkdir","fs_move","fs_copy","fs_delete_trash","ui_match_semantic","ui_semantic_map","media_transcode","video_render"):
                    workspace=pathlib.Path(self.cfg.get("workspace") or os.path.expanduser("~/AethiWorkspace")).resolve()
                    workspace.mkdir(parents=True,exist_ok=True)
                    def local_path(name):
                        dest=(workspace/str(name)).resolve()
                        if dest!=workspace and workspace not in dest.parents:raise ValueError("Path outside approved workspace")
                        return dest
                    if action in ("file_list","fs_list"):
                        target=local_path(step.get("path","."))
                        completed.append({"action":action,"entries":[{"name":f.name,"directory":f.is_dir(),"bytes":f.stat().st_size if f.is_file() else None} for f in target.iterdir()]})
                    elif action=="fs_read":
                        target=local_path(step["path"])
                        if not target.is_file():raise ValueError("File not found")
                        limit=max(1,min(int(step.get("max_bytes",256*1024)),2*1024*1024))
                        data=target.read_bytes()[:limit]
                        completed.append({"action":action,"path":str(target.relative_to(workspace)),"bytes":target.stat().st_size,"text":data.decode("utf-8",errors="replace")})
                    elif action=="fs_write":
                        target=local_path(step["path"])
                        if target.exists() and not step.get("user_confirmed") and step.get("overwrite") is not True:
                            return {"ok":False,"paused":True,"completed":len(completed),"results":completed,"error":"overwrite_confirmation_required","path":str(target.relative_to(workspace))}
                        target.parent.mkdir(parents=True,exist_ok=True)
                        content=str(step.get("content",""))
                        target.write_text(content,encoding="utf-8")
                        if not target.is_file():raise RuntimeError("Post-action verify failed: file missing after write")
                        completed.append({"action":action,"path":str(target.relative_to(workspace)),"bytes":target.stat().st_size,"verified":True})
                    elif action=="fs_mkdir":
                        target=local_path(step["path"]);target.mkdir(parents=True,exist_ok=True)
                        if not target.is_dir():raise RuntimeError("Post-action verify failed: directory not created")
                        completed.append({"action":action,"path":str(target.relative_to(workspace)),"verified":True})
                    elif action=="fs_move":
                        src_p=local_path(step["src"]);dst_p=local_path(step["dest"])
                        if not src_p.exists():raise ValueError("Source not found")
                        dst_p.parent.mkdir(parents=True,exist_ok=True)
                        shutil.move(str(src_p),str(dst_p))
                        if not dst_p.exists():raise RuntimeError("Post-action verify failed: destination missing")
                        completed.append({"action":action,"src":str(src_p.relative_to(workspace)),"dest":str(dst_p.relative_to(workspace)),"verified":True})
                    elif action=="fs_copy":
                        src_p=local_path(step["src"]);dst_p=local_path(step["dest"])
                        if not src_p.exists():raise ValueError("Source not found")
                        dst_p.parent.mkdir(parents=True,exist_ok=True)
                        if src_p.is_dir():shutil.copytree(str(src_p),str(dst_p),dirs_exist_ok=False)
                        else:shutil.copy2(str(src_p),str(dst_p))
                        if not dst_p.exists():raise RuntimeError("Post-action verify failed: copy missing")
                        completed.append({"action":action,"src":str(src_p.relative_to(workspace)),"dest":str(dst_p.relative_to(workspace)),"verified":True})
                    elif action=="fs_delete_trash":
                        target=local_path(step["path"])
                        if not target.exists():raise ValueError("Target not found")
                        trash=workspace/".aethi_trash";trash.mkdir(parents=True,exist_ok=True)
                        dest=trash/(str(int(time.time()))+"_"+target.name)
                        shutil.move(str(target),str(dest))
                        completed.append({"action":action,"trashed":str(target.relative_to(workspace)),"trashPath":str(dest.relative_to(workspace)),"verified":not target.exists()})
                    elif action=="ui_semantic_map":
                        items=step.get("elements",[])
                        mapped=[f"[{i+1}] {x.get('role') or x.get('controlType') or 'node'} \"{x.get('name') or x.get('ariaLabel') or x.get('placeholder') or ''}\"" for i,x in enumerate(items[:200])]
                        completed.append({"action":action,"count":len(mapped),"map":"\n".join(mapped)})
                    elif action=="ui_match_semantic":
                        res=self.match_semantic(step.get("elements",[]),step.get("role",""))
                        if not res.get("ok"):return {"ok":False,"paused":True,"completed":len(completed),"results":completed,**res}
                        completed.append({"action":action,**res})
                    elif action=="video_render":
                        result=render_timeline_bundle(local_path(step["input"]),local_path(step["output"]),self.executor.resolver.resolve_ffmpeg());completed.append({"action":action,**result})
                    else:
                        src=local_path(step["input"]);out=local_path(step["output"]);preset=step.get("preset","720p")
                        if preset not in ("720p","1080p"):raise ValueError("Unsupported media preset")
                        if not src.is_file() or out.exists():raise ValueError("Missing input or output already exists")
                        ff=self.executor.resolver.resolve_ffmpeg()
                        if not ff:raise ValueError("FFmpeg not installed")
                        height="720" if preset=="720p" else "1080"
                        out.parent.mkdir(parents=True,exist_ok=True)
                        subprocess.run([ff,"-n","-i",str(src),"-vf","scale=-2:"+height,"-c:v","libx264","-crf","23","-c:a","aac",str(out)],check=True,timeout=1800,capture_output=True)
                        completed.append({"action":action,"output":str(out.relative_to(workspace)),"bytes":out.stat().st_size})
                else:
                    if action=="run_cmd" and not isinstance(step.get("args"),list):raise ValueError("run_cmd requires argv")
                    result=self.executor.run_task([step])
                    if not result["ok"]:return {"ok":False,"completed":len(completed),"results":completed,"error":result["error"]}
                    completed.append({"action":action,"ok":True})
            return {"ok":True,"completed":len(completed),"results":completed}
        if kind=="chat":
            text=self.llm(p["messages"])
            self.chat.save_message(p["thread_id"],"user",p["message"])
            self.chat.save_message(p["thread_id"],"assistant",text)
            return {"ok":True,"text":text}
        if kind=="chat_save":
            for m in p.get("messages",[p]):
                if m.get("role") in ("user","assistant"):
                    self.chat.save_message(str(p["thread_id"]),str(m["role"]),str(m["content"]),p.get("title"))
            return {"ok":True}
        if kind=="chat_get_thread":return {"ok":True,"messages":self.chat.get_thread_messages(str(p["thread_id"]))}
        if kind=="translate":
            text=self.llm([{"role":"system","content":"Translate faithfully. Return only translated text."},{"role":"user","content":str(p.get("targetLang","English"))+":\n"+str(p.get("text",""))}])
            return {"ok":True,"translatedText":text,"detectedSource":p.get("sourceLang","Auto")}
        if kind=="vision":
            image=str(p["imageBase64"])
            if not image.startswith("data:"):image="data:"+p.get("mimeType","image/png")+";base64,"+image
            analysis=self.llm([{"role":"user","content":[{"type":"text","text":p.get("prompt","Analyze the image")},{"type":"image_url","image_url":{"url":image}}]}])
            return {"ok":True,"analysis":analysis}
        if kind=="stt":
            if not self.active_command:raise RuntimeError("Missing signed command")
            result=self.post("/aethi/infer",{"command_id":self.active_command,"audio":{"dataBase64":p["dataBase64"],"mimeType":p.get("mimeType","audio/webm"),"name":p.get("fileName","recording.webm")}})
            return {"ok":True,"text":result["text"]}
        if kind=="workflow":
            results=[];value={}
            for step in p["workflow"]["steps"]:
                action=step["action"]
                if action=="fetch_api":
                    target=step["targetEndpoint"]
                    if not target.startswith("/api/"):raise ValueError("Workflow fetch requires a relative /api endpoint")
                    if target!="/api/health":raise ValueError("Only the public health endpoint is available without a browser session")
                    with urllib.request.build_opener(NoRedirect()).open(self.base+target,timeout=15) as r:value=json.loads(r.read())
                elif action=="transform_json":value=json.loads(json.dumps(value))
                elif action=="ai_digest":value={"digest":self.llm([{"role":"user","content":"Summarize: "+json.dumps(value)}])}
                else:raise ValueError("Unsupported workflow action: "+action)
                results.append({"step":step["name"],"ok":True,"data":value})
            return {"ok":True,"status":"completed","stepsExecuted":len(results),"results":results}
        if kind=="bot":
            if p.get("botType")=="ai-digest":return {"ok":True,"summary":self.llm([{"role":"user","content":"Summarize: "+str(p.get("payload",""))}])}
            if not self.active_command:raise RuntimeError("Missing signed website command")
            if "network" not in self.allow:raise ValueError("Network utility capability not enabled on this device")
            return self.post("/aethi/network-tool",{"command_id":self.active_command})
        raise ValueError("Unsupported command kind: "+kind)
    def flush(self):
        with sqlite3.connect(self.db) as c: pending=c.execute("SELECT id,result FROM journal WHERE result IS NOT NULL AND reported=0").fetchall()
        for id,result in pending:
            self.post("/aethi/result",{"command_id":id,"result":json.loads(result)})
            with sqlite3.connect(self.db) as c:c.execute("UPDATE journal SET reported=1 WHERE id=?",(id,));c.commit()
    def heartbeat(self):
        while not self.stop.wait(15):
            try:
                self.post("/aethi/heartbeat",{"capabilities":self.capabilities(),"version":AETHI_VERSION})
                self._emit_status("ONLINE","Heartbeat OK")
            except Exception as exc:
                self._emit_status("OFFLINE",str(exc))
    def run(self):
        self._emit_status("CONNECTING","Connecting to "+self.base)
        try:
            self.post("/aethi/heartbeat",{"capabilities":self.capabilities(),"version":AETHI_VERSION})
            self._emit_status("ONLINE","Connected to AethexFlow")
            self._emit_log("Connected · heartbeat verified")
        except Exception as exc:
            self._emit_status("OFFLINE",str(exc))
            self._emit_log("Initial heartbeat failed: "+str(exc))
        try: self.sync_dataset()
        except Exception as exc: self._emit_log("Dataset sync deferred: "+str(exc))
        threading.Thread(target=self.heartbeat,daemon=True).start()
        print("Aethi v"+AETHI_VERSION,"connected to",self.base,"device",self.device,flush=True)
        while not self.stop.is_set():
            try:
                self.flush()
                response=self.post("/aethi/poll",{"capabilities":self.capabilities(),"version":AETHI_VERSION})
                envelope=response.get("envelope")
                if envelope:
                    cmd=self.verify(envelope)
                    with contextlib.closing(sqlite3.connect(self.db)) as c:
                        inserted=c.execute("INSERT OR IGNORE INTO journal(id) VALUES(?)",(cmd["id"],)).rowcount;c.commit()
                    if inserted:
                        try:result=self.execute(cmd)
                        except Exception as exc:result={"ok":False,"error":str(exc)}
                        with sqlite3.connect(self.db) as c:c.execute("UPDATE journal SET result=? WHERE id=?",(json.dumps(result,ensure_ascii=False),cmd["id"]));c.commit()
                    self.flush()
                self.stop.wait(2)
            except urllib.error.HTTPError as exc:
                print("Aethi server HTTP",exc.code,flush=True)
                if exc.code==401:raise RuntimeError("Device revoked or invalid; pair again")
                self.stop.wait(5)
            except Exception as exc:
                print("Aethi:",str(exc),flush=True);self.stop.wait(5)

def config_paths():
    root=pathlib.Path(get_storage_dir())
    return root/"config.json",root/"device-token.bin"

def save_config(cfg, token):
    config,secret=config_paths()
    if os.name=="nt":secret.write_bytes(dpapi_protect(token.encode()))
    else:
        fd=os.open(secret,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
        with os.fdopen(fd,"wb") as f:f.write(token.encode())
        os.chmod(secret,0o600)
    config.write_text(json.dumps({k:v for k,v in cfg.items() if k in ("url","device_id","workspace","allow")},indent=2),encoding="utf-8")
    if os.name!="nt":os.chmod(config,0o600)

def load_config():
    config,secret=config_paths()
    return {k:v for k,v in json.loads(config.read_text(encoding="utf-8")).items() if k in ("url","device_id","workspace","allow")},dpapi_unprotect(secret.read_bytes()).decode()

def validate_config(cfg):
    target=urllib.parse.urlparse(cfg["url"])
    if target.scheme!="https" or not target.hostname or target.username or target.password or target.query or target.fragment or target.path not in ("","/"):raise ValueError("Use the final authenticated HTTPS website origin")
    import ipaddress
    try:
        ip=ipaddress.ip_address(target.hostname)
        if not ip.is_global:raise ValueError("Private IP website addresses are not supported")
    except ValueError as exc:
        if "Private IP" in str(exc):raise
    if target.hostname.lower() in ("localhost",) or target.hostname.endswith(".local"):raise ValueError("Use the public HTTPS website")
    import uuid
    uuid.UUID(cfg["device_id"])

def main():
    parser=argparse.ArgumentParser(description="Aethi desktop outbound executor")
    parser.add_argument("--pair",action="store_true");parser.add_argument("--gui",action="store_true");parser.add_argument("--url");parser.add_argument("--device-id");parser.add_argument("--workspace");parser.add_argument("--allow",default=None,help="Comma-separated native actions enabled on this machine")
    args=parser.parse_args()
    if args.gui or (len(sys.argv)==1 and not config_paths()[0].exists()):
        import tkinter as tk
        from tkinter import ttk,messagebox,filedialog
        root=tk.Tk()
        root.title(f"AethexFlow · Aethi v{AETHI_VERSION}")
        root.geometry("700x760")
        root.configure(bg="#0d0f14")
        style=ttk.Style(root)
        try: style.theme_use("clam")
        except Exception: pass
        style.configure("AF.TFrame",background="#0d0f14")
        style.configure("AF.TLabel",background="#0d0f14",foreground="#e5e7eb",font=("Segoe UI",9))
        style.configure("AF.TCheckbutton",background="#141821",foreground="#d1d5db",font=("Segoe UI",9))

        # --- Compact AethexFlow Branding Card ---
        card=tk.Frame(root,bg="#141821",highlightbackground="#e11d48",highlightthickness=1,padx=16,pady=12)
        card.pack(fill="x",padx=16,pady=(14,10))
        top_row=tk.Frame(card,bg="#141821")
        top_row.pack(fill="x")
        brand_col=tk.Frame(top_row,bg="#141821")
        brand_col.pack(side="left")
        tk.Label(brand_col,text="AETHEXFLOW",bg="#141821",fg="#fb7185",font=("Segoe UI",8,"bold")).pack(anchor="w")
        tk.Label(brand_col,text=f"Aethi Desktop  ·  v{AETHI_VERSION}",bg="#141821",fg="#ffffff",font=("Segoe UI",14,"bold")).pack(anchor="w")
        tk.Label(brand_col,text="Website-only secure bridge · RAM-only D1 Semantic Tree",bg="#141821",fg="#9ca3af",font=("Segoe UI",8)).pack(anchor="w")
        badge_var=tk.StringVar(value="OFFLINE")
        badge=tk.Label(top_row,textvariable=badge_var,bg="#27272a",fg="#f87171",font=("Segoe UI",9,"bold"),padx=12,pady=5)
        badge.pack(side="right",anchor="n")

        # --- Pairing Form ---
        form=tk.Frame(root,bg="#0d0f14")
        form.pack(fill="x",padx=16)
        fields={};existing={};token=""
        try:existing,token=load_config()
        except Exception:pass
        for label,key in [("Site HTTPS URL","url"),("Device ID (UUID)","device_id"),("Device Token (64 chars)","token"),("Workspace Folder","workspace")]:
            ttk.Label(form,text=label,style="AF.TLabel").pack(anchor="w",pady=(6,1))
            val=token if key=="token" else existing.get(key,"https://aethexflow.online" if key=="url" else "")
            entry=tk.Entry(form,show="*" if key=="token" else "",bg="#181c26",fg="#f9fafb",insertbackground="#ffffff",relief="flat",highlightthickness=1,highlightbackground="#2b3140",font=("Segoe UI",9))
            entry.insert(0,val);entry.pack(fill="x",ipady=5);fields[key]=entry
            if key=="workspace":
                def choose(w=entry):
                    path=filedialog.askdirectory()
                    if path:w.delete(0,tk.END);w.insert(0,path)
                tk.Button(form,text="Browse Folder",command=choose,bg="#1f2533",fg="#e5e7eb",relief="flat",padx=10,pady=3,font=("Segoe UI",8)).pack(anchor="e",pady=(3,0))

        # --- Dynamic Capability Checkboxes (no raw comma typing) ---
        cap_box=tk.Frame(root,bg="#141821",highlightbackground="#252b3b",highlightthickness=1,padx=12,pady=8)
        cap_box.pack(fill="x",padx=16,pady=(10,8))
        tk.Label(cap_box,text="Enabled Dynamic Capabilities",bg="#141821",fg="#f3f4f6",font=("Segoe UI",9,"bold")).pack(anchor="w",pady=(0,4))
        saved_allow=set(existing.get("allow",DEFAULT_CAPABILITIES))
        cap_groups={
            "File & OS Primitives (fs_list, read, write, mkdir, move, copy, trash)": ["fs_list","fs_read","fs_write","fs_mkdir","fs_move","fs_copy","fs_delete_trash","file_list"],
            "Semantic UI / Form Tree (DOM/ARIA/UIA — no visual guessing)": ["ui_semantic_map","ui_match_semantic"],
            "Media Engine (FFmpeg transcode & timeline render)": ["media_transcode","video_render"],
            "Core Diagnostics (env_scan, sleep)": ["env_scan","sleep"],
            "Advanced Desktop Control (open_app, click, type_text, hotkey)": ["open_app","click","type_text","hotkey"],
        }
        group_vars={}
        for glabel,gcaps in cap_groups.items():
            var=tk.BooleanVar(value=any(c in saved_allow for c in gcaps) if glabel!="Advanced Desktop Control (open_app, click, type_text, hotkey)" else all(c in saved_allow for c in gcaps))
            ttk.Checkbutton(cap_box,text=glabel,variable=var,style="AF.TCheckbutton").pack(anchor="w",pady=1)
            group_vars[glabel]=(var,gcaps)

        # --- Action Buttons ---
        status_var=tk.StringVar(value="Ready. Pair once, then click Save & Start.")
        tk.Label(root,textvariable=status_var,bg="#0d0f14",fg="#9ca3af",font=("Segoe UI",8)).pack(anchor="w",padx=16,pady=(0,4))
        btn_row=tk.Frame(root,bg="#0d0f14");btn_row.pack(fill="x",padx=16,pady=(0,8))
        log_box=tk.Text(root,height=9,bg="#0a0c10",fg="#d1d5db",relief="flat",highlightthickness=1,highlightbackground="#222836",font=("Consolas",8),state="disabled")
        log_box.pack(fill="both",expand=True,padx=16,pady=(0,12))
        def add_log(msg):
            stamp=time.strftime("%H:%M:%S")
            log_box.configure(state="normal");log_box.insert("end",f"[{stamp}] {msg}\n");log_box.see("end");log_box.configure(state="disabled")
        def set_badge(state,detail=""):
            palette={"ONLINE":("#052e16","#4ade80"),"CONNECTING":("#3f2e05","#facc15"),"OFFLINE":("#3b0f14","#f87171")}
            bg,fg=palette.get(state,("#27272a","#e5e7eb"))
            badge_var.set(state);badge.configure(bg=bg,fg=fg)
            if detail: status_var.set(detail)
        agent=[None]
        def stop_agent():
            if agent[0]:
                agent[0].stop.set();agent[0]=None
                set_badge("OFFLINE","Stopped by user")
                add_log("Agent stopped.")
            start_btn.configure(state="normal");stop_btn.configure(state="disabled")
        def check_updates():
            url=fields["url"].get().strip().rstrip("/")
            if not url.startswith("https://"):
                messagebox.showerror("AethexFlow","Enter a valid HTTPS website URL first.");return
            add_log("Checking updates from "+url)
            def run_chk():
                try:
                    with urllib.request.build_opener(NoRedirect()).open(url+"/api/v1/aethi/releases/current",timeout=15) as r:
                        info=json.loads(r.read())
                    latest=str(info.get("version") or AETHI_VERSION)
                    msg=f"Installed: v{AETHI_VERSION} | Latest: v{latest}"
                    if latest!=AETHI_VERSION: msg+=" (Update available)"
                    else: msg+=" (Up to date)"
                    root.after(0,lambda m=msg:(status_var.set(m),add_log(m)))
                except Exception as exc:
                    root.after(0,lambda e=str(exc):add_log("Update check failed: "+e))
            threading.Thread(target=run_chk,daemon=True).start()
        def start():
            try:
                allow=[]
                for var,gcaps in group_vars.values():
                    if var.get(): allow.extend(gcaps)
                cfg={k:v.get().strip() for k,v in fields.items() if k!="token"};cfg["allow"]=sorted(set(allow))
                validate_config(cfg);t=fields["token"].get().strip()
                if len(t)!=64:raise ValueError("Device token must be exactly 64 characters")
                save_config(cfg,t)
                def work():
                    try:
                        ag=Agent(cfg,t)
                        ag.on_status=lambda s,d="":root.after(0,lambda st=s,dt=d:set_badge(st,dt))
                        ag.on_log=lambda m:root.after(0,lambda msg=m:add_log(msg))
                        agent[0]=ag;ag.run()
                    except Exception as e:
                        root.after(0,lambda m=str(e):(set_badge("OFFLINE",m),add_log("Error: "+m),start_btn.configure(state="normal"),stop_btn.configure(state="disabled")))
                threading.Thread(target=work,daemon=True).start()
                set_badge("CONNECTING","Starting agent...")
                add_log(f"Starting AethexFlow · Aethi v{AETHI_VERSION}")
                start_btn.configure(state="disabled");stop_btn.configure(state="normal")
            except Exception as e:
                messagebox.showerror("AethexFlow · Aethi",str(e))
        start_btn=tk.Button(btn_row,text="Save & Start",command=start,bg="#e11d48",fg="#ffffff",relief="flat",padx=16,pady=6,font=("Segoe UI",9,"bold"))
        start_btn.pack(side="left",padx=(0,8))
        stop_btn=tk.Button(btn_row,text="Stop",command=stop_agent,bg="#27272a",fg="#e5e7eb",relief="flat",padx=14,pady=6,font=("Segoe UI",9),state="disabled")
        stop_btn.pack(side="left",padx=(0,8))
        tk.Button(btn_row,text="Check Updates",command=check_updates,bg="#1f2533",fg="#e5e7eb",relief="flat",padx=12,pady=6,font=("Segoe UI",9)).pack(side="left")
        def close():
            stop_agent();root.destroy()
        root.protocol("WM_DELETE_WINDOW",close)
        root.mainloop();return
    if args.pair:
        cfg={"url":args.url or input("Site HTTPS URL: ").strip(),"device_id":args.device_id or input("Device ID: ").strip(),"workspace":args.workspace or os.path.expanduser("~/AethiWorkspace"),"allow":(args.allow or "sleep,env_scan,file_list,media_transcode,video_render").split(",")}
        validate_config(cfg);token=getpass.getpass("Device token: ").strip()
        if len(token)!=64:raise ValueError("Invalid device token")
        save_config(cfg,token)
    else:cfg,token=load_config()
    agent=Agent(cfg,token)
    try:agent.run()
    finally:
        agent.stop.set()


if __name__=="__main__":
    main()
