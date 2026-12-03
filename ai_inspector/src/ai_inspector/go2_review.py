"""Complete local, calibrated Go2 inspections against their pinned project IFC."""
import hashlib
import json
import logging
import os
from pathlib import Path
import subprocess
import time

from .go2_capture import Go2Queue


def run_go2_reviews(service, stop):
    engine = Path(__file__).resolve().parents[3] / "geometry-engine"
    script = engine / "geometry_engine" / "comparison" / "b01_comparison.py"
    default_python = engine / "myenv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    python = Path(os.environ.get("INSPECTOR_GO2_GEOMETRY_PYTHON", default_python))
    if not (script.is_file() and python.is_file()):
        logging.getLogger(__name__).warning("Go2 comparison runtime unavailable")
        return
    queue = Go2Queue(service.settings.data_dir)
    while not stop.is_set():
        try:
            with queue.connection() as db:
                job = db.execute("""SELECT m.id, m.guid, m.model_sha, r.report AS previous FROM missions m
                    LEFT JOIN window_reports r ON r.job=m.id
                    WHERE m.status='complete' AND (r.job IS NULL OR
                    (json_type(r.report,'$.overlay')='object' AND json_type(r.report,'$.overlay.design_outline') IS NULL
                     AND json_extract(r.report,'$.annotation_attempted') IS NULL) OR
                    (json_type(r.report,'$.overlay')='object' AND json_extract(r.report,'$.scan_sha256') IS NULL
                     AND json_extract(r.report,'$.scan_attempted') IS NULL))
                    ORDER BY (r.job IS NOT NULL), m.created LIMIT 1""").fetchone()
            if job is None:
                stop.wait(2)
                continue
            try:
                model = service.bim_store.path_for(job["model_sha"])
                with model.open("rb") as source:
                    if hashlib.file_digest(source, "sha256").hexdigest() != job["model_sha"]:
                        raise ValueError("IFC revision unavailable")
                proc = subprocess.run([str(python), str(script), str(model), job["guid"],
                                       str(queue.root/job["id"]/"capture")],
                                      capture_output=True, timeout=90, check=True)
                report = json.loads(proc.stdout)
            except (FileNotFoundError, ValueError):
                report = {"outcome":"inconclusive","reason":"The original IFC revision or saved evidence is unavailable."}
            report["scan_attempted"] = True
            report.update(model_sha256=job["model_sha"], window_guid=job["guid"], completed_at=time.time())
            with queue.connection() as db:
                if job["previous"]:
                    saved = json.loads(job["previous"])
                    if (report.get("views") == saved.get("views") and report.get("outcome") == saved["outcome"]
                            and report.get("overlay") and report.get("delta_m") == saved.get("delta_m")):
                        saved["overlay"] = report["overlay"]
                        if report.get("scan_sha256") and saved.get("model_sha256") == job["model_sha"]:
                            saved["scan_sha256"] = report["scan_sha256"]
                    saved["scan_attempted"] = True
                    saved["annotation_attempted"] = True
                    db.execute("UPDATE window_reports SET report=? WHERE job=? AND report=?",
                               (json.dumps(saved, allow_nan=False), job["id"], job["previous"]))
                    continue
                db.execute("INSERT OR IGNORE INTO window_reports(job,report) VALUES(?,?)",
                           (job["id"], json.dumps(report, allow_nan=False)))
        except Exception:
            logging.getLogger(__name__).exception("Could not finish the Go2 window comparison")
            stop.wait(10)

