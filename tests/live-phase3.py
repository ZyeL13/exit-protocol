"""Coordinator-only live HTTP runner. Credentials come exclusively from process env.

Run after npm run build and applying supabase/schema.sql. Starts its own loopback
production server, times cold inspections, verifies eventual snapshots with the
shared read-only helper, adds wSOL/Fartcoin, and checks twice. No credential
lookup, remote configuration, or deployment occurs.
"""
import argparse
import datetime
import json
import os
from pathlib import Path
import signal
import subprocess
import time
import urllib.error
import urllib.request
from supabase_read import read_rows

ROOT = Path(__file__).resolve().parents[1]
TOKENS = {
    "wsol": "So11111111111111111111111111111111111111112",
    "fartcoin": "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump",
}
SECRET_ENV = ("COINGECKO_API_KEY", "SUPABASE_SERVICE_ROLE_KEY")


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def save(value):
    text = json.dumps(value, indent=2) + "\n"
    for name in SECRET_ENV:
        secret = os.environ.get(name)
        if secret:
            text = text.replace(secret, "[REDACTED]")
    (ROOT / "logs/live-phase3-results.json").write_text(text)


def request(base, path, body=None):
    kwargs = {"headers": {"Accept": "application/json"}}
    if body is not None:
        kwargs.update(data=json.dumps(body).encode(), method="POST")
        kwargs["headers"]["Content-Type"] = "application/json"
    req = urllib.request.Request(base + path, **kwargs)
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=12) as response:
            return response.status, json.load(response), round((time.perf_counter() - started) * 1000, 2)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error), round((time.perf_counter() - started) * 1000, 2)


def wait_for_snapshot(mint, inspected_at, timeout=10.0):
    started = time.perf_counter()
    deadline = started + timeout
    attempts = 0
    last_read_failed = False
    while time.perf_counter() < deadline:
        attempts += 1
        try:
            rows = read_rows("token_snapshots", {
                "select": "id,token_address,inspected_at",
                "token_address": "eq." + mint,
                "inspected_at": "eq." + inspected_at,
                "limit": "1",
            }, timeout=min(3.0, max(0.001, deadline - time.perf_counter())))
            last_read_failed = False
            if rows:
                return {"status": "stored", "pollWallMs": round((time.perf_counter() - started) * 1000, 2), "attempts": attempts, "row": rows[0]}
        except RuntimeError:
            last_read_failed = True
        remaining = deadline - time.perf_counter()
        if remaining > 0:
            time.sleep(min(0.25, remaining))
    detail = "the last read failed" if last_read_failed else "the row was absent"
    raise AssertionError(f"Queued snapshot for {mint} at {inspected_at} did not land within {timeout:g}s ({attempts} reads; {detail}). Check [snapshot after] in the server log.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=3103)
    parser.add_argument("--fresh-second", action="store_true", help="Wait 61s for a second fresh market observation instead of verifying immediate cache replay.")
    args = parser.parse_args()
    required = ("COINGECKO_API_KEY", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY")
    if not all(os.environ.get(name) for name in required):
        raise SystemExit("Set the three existing service credentials in the process environment before running; no lookup is performed.")
    base = f"http://127.0.0.1:{args.port}"
    results = {"startedAt": now(), "kind": "LIVE PROVIDERS + SUPABASE", "inspections": {}, "coldWallTimeTargetMs": 9800, "snapshotLandingTimeoutMs": 10000}
    env = dict(os.environ, NEXT_TELEMETRY_DISABLED="1")
    # Production build uses process env; never write a credential into .env.local.
    with (ROOT / "logs/live-phase3-server.log").open("w") as log:
        server = subprocess.Popen(["npm", "run", "start", "--", "--hostname", "127.0.0.1", "--port", str(args.port)],
                                  cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("Production server exited; inspect the local server log.")
                try:
                    with urllib.request.urlopen(base, timeout=3) as response:
                        html = response.read().decode()
                    for heading in ("INSPECT", "STRESS TEST", "ASSESSMENT", "MONITOR", "ALERT"):
                        assert heading in html, f"Missing flow section: {heading}"
                    break
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(1)
            else:
                raise RuntimeError("Production server did not become ready.")

            for name, mint in TOKENS.items():
                status, report, elapsed = request(base, "/api/inspect", {"address": mint})
                results["inspections"][name] = {"httpStatus": status, "wallMs": elapsed, "report": report}
                save(results)
                assert status == 200, f"{name} inspect returned HTTP {status}; see results JSON."
                assert elapsed < 9800, f"{name} exceeded the wall-time target: {elapsed}ms"
                assert report["cache"]["hit"] is False, "Runner must start with a cold mint cache."
                assert report["assessment"]["status"] == "OBSERVE", f"{name} current market conditions differ from the expected calibration; inspect its evidence."
                assert report["snapshotStorage"]["status"] == "queued", "Cold inspect must queue the snapshot after the response."
                assert [q["sellUsd"] for q in report["exitQuotes"]] == [100, 1000, 10000]
                for quote in report["exitQuotes"]:
                    if quote["status"] == "available":
                        assert quote["outputUsdc"] > 0
                        assert "below" in quote["comparison"] or "above" in quote["comparison"]
                    else:
                        assert quote["reason"] and quote["outputUsdc"] is None
                landing = wait_for_snapshot(mint, report["inspectedAt"])
                results["inspections"][name]["snapshotLanding"] = landing
                save(results)
                print(f"{name}: {report['assessment']['status']} · cold {elapsed}ms · snapshot landed after {landing['pollWallMs']}ms · quotes {[q['status'] for q in report['exitQuotes']]}", flush=True)
            # Exactly ten IP request units in this sequence, including both list reads.
            for mint in TOKENS.values():
                status, added, _ = request(base, "/api/watch", {"address": mint})
                assert status == 200 and added["added"], "Watch add failed; apply schema and ensure the two shared slots contain only these mints."
            status, first, elapsed = request(base, "/api/watch/check", {})
            results["firstCheck"] = {"httpStatus": status, "wallMs": elapsed, "result": first}
            assert status == 200 and len(first["results"]) == 2
            assert all(row["outcome"] != "failed" for row in first["results"])
            status, before, _ = request(base, "/api/watch")
            assert status == 200 and before["mode"] == "supabase"
            results["beforeSecondCheck"] = before
            if args.fresh_second:
                print("Waiting 61s for a fresh second observation; genuine market changes may fire rules.", flush=True)
                time.sleep(61)
            status, second, elapsed = request(base, "/api/watch/check", {})
            results["secondCheck"] = {"httpStatus": status, "wallMs": elapsed, "result": second}
            assert status == 200
            status, after, _ = request(base, "/api/watch")
            assert status == 200
            results["afterSecondCheck"] = after
            if not args.fresh_second:
                assert second["cached"] is True, "Immediate repeat must use the 60s check gate."
                assert {row["id"] for row in before["alerts"]} == {row["id"] for row in after["alerts"]}, "Cache replay wrote an alert."
            else:
                assert all(row["outcome"] != "failed" for row in second["results"])
                for row in second["results"]:
                    comparison = row["comparison"]
                    previous, current = comparison["previous"], comparison["current"]
                    if previous and all(previous[key] == current[key] for key in ("primaryPool", "primaryReserveUsd", "status", "quote1000", "poolAddresses")):
                        assert comparison["alerts"] == [], "Unchanged exit conditions emitted an alert."
            assert all(row["lastCheckedAt"] for row in after["tokens"])
            results.update(finishedAt=now(), result="PASS", note="Cache replay proves idempotence. The separate controlled deterioration runner proves rule firing; live conditions may change.")
            save(results)
            print("PASS · logs/live-phase3-results.json", flush=True)
        except Exception as error:
            results.update(failedAt=now(), result="FAIL", reason=str(error))
            save(results)
            raise
        finally:
            if server.poll() is None:
                os.killpg(server.pid, signal.SIGTERM)
                try:
                    server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(server.pid, signal.SIGKILL)


if __name__ == "__main__":
    main()
