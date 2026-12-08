"""Record the required production build without a foreground tool timeout."""
import datetime
import json
from pathlib import Path
import subprocess
import os

ROOT = Path(__file__).resolve().parents[1]
started = datetime.datetime.now(datetime.timezone.utc).isoformat()
with (ROOT / "logs/build.log").open("w") as log:
    result = subprocess.run(
        ["npm", "run", "build"], cwd=ROOT,
        env={**os.environ, "NEXT_TELEMETRY_DISABLED": "1"},
        stdout=log, stderr=subprocess.STDOUT,
    )
(ROOT / "logs/build-result.json").write_text(json.dumps({
    "command": "npm run build", "startedAt": started,
    "finishedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "exitCode": result.returncode,
}, indent=2) + "\n")
