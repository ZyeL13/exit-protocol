"""Record the required production build without a foreground tool timeout."""
import argparse
import datetime
import json
from pathlib import Path
import subprocess
import os

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--npm-cli", type=Path, help="Run this npm CLI JavaScript file with node instead of resolving npm from PATH.")
args = parser.parse_args()
command = (["node", str(args.npm_cli), "--cache", str(ROOT / ".npm-cache"), "--no-update-notifier"] if args.npm_cli else ["npm"]) + ["run", "build"]
started = datetime.datetime.now(datetime.timezone.utc).isoformat()
with (ROOT / "logs/build.log").open("w") as log:
    result = subprocess.run(
        command, cwd=ROOT,
        env={**os.environ, "NEXT_TELEMETRY_DISABLED": "1"},
        stdout=log, stderr=subprocess.STDOUT,
    )
(ROOT / "logs/build-result.json").write_text(json.dumps({
    "command": "npm run build", "invocation": command, "startedAt": started,
    "finishedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "exitCode": result.returncode,
}, indent=2) + "\n")
