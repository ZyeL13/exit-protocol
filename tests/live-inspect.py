"""Read-only provider probes and real HTTP inspections; no real keys in app env."""
import datetime
import json
import os
from pathlib import Path
import signal
import subprocess
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
HELPER = "/home/hatch/workspace/custom-connectors/custom.coingecko/bin/cg.py"
TOKENS = {
    "wsol": "So11111111111111111111111111111111111111112",
    "fartcoin": "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump",
}


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def save(name, value):
    (ROOT / "logs" / name).write_text(json.dumps(value, indent=2) + "\n")


def cg(command, mint):
    completed = subprocess.run(
        ["python3", HELPER, command, mint], cwd=ROOT,
        capture_output=True, text=True, timeout=35, check=True,
    )
    return json.loads(completed.stdout)


def main():
    probes = {"checkedAt": now(), "coinGecko": {}}
    for name, mint in TOKENS.items():
        print(f"Verifying {name} via read-only CoinGecko helper", flush=True)
        info = cg("info", mint)
        pools = cg("pools", mint)
        assert pools.get("data"), f"{name} has no real pool records"
        probes["coinGecko"][name] = {"mint": mint, "info": info, "pools": pools}
    quote_url = (
        "https://api.jup.ag/swap/v2/order?inputMint=" + TOKENS["wsol"]
        + "&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=100000000"
    )
    curl = subprocess.run(
        ["curl", "--fail-with-body", "--silent", "--show-error", "--max-time", "25", quote_url],
        cwd=ROOT, capture_output=True, text=True, timeout=30, check=True,
    )
    quote = json.loads(curl.stdout)
    assert quote.get("transaction", "missing") is None
    assert int(quote["outAmount"]) > 0
    probes["jupiter"] = {"checkedAt": now(), "url": quote_url, "response": quote}
    probes["docs"] = [
        "https://developers.jup.ag/docs/swap",
        "https://developers.jup.ag/docs/swap/order-and-execute",
    ]
    save("provider-checks.json", probes)

    env = dict(os.environ)
    for key in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"):
        env.pop(key, None)
    env.update({
        "COINGECKO_BASE_URL": "https://api.geckoterminal.com/api/v2",
        "COINGECKO_API_KEY": "dummy",
        "NEXT_TELEMETRY_DISABLED": "1",
    })
    # Bind only to loopback and terminate only our own process group afterward.
    with (ROOT / "logs/dev-server.log").open("w") as log:
        server = subprocess.Popen(
            ["npm", "run", "dev", "--", "--hostname", "127.0.0.1", "--port", "3102"],
            cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
        )
        try:
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("Dev server exited; see logs/dev-server.log")
                try:
                    with urllib.request.urlopen("http://127.0.0.1:3102", timeout=3) as response:
                        assert response.status == 200
                        break
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(1)
            else:
                raise RuntimeError("Dev server did not become ready")

            results = {"startedAt": now(), "appKey": "dummy", "supabaseEnv": "absent", "tokens": {}}
            for name, mint in TOKENS.items():
                print(f"Live POST /api/inspect: {name}", flush=True)
                request = urllib.request.Request(
                    "http://127.0.0.1:3102/api/inspect",
                    data=json.dumps({"address": mint}).encode(),
                    headers={"Content-Type": "application/json"}, method="POST",
                )
                with urllib.request.urlopen(request, timeout=100) as response:
                    report = json.load(response)
                    assert response.status == 200
                save(f"live-{name}.json", report)
                assert report["metrics"]["poolCount"] > 0
                assert all(pool["dex"] != "Unknown DEX" for pool in report["pools"])
                assert report["snapshotStorage"]["status"] == "skipped"
                assert [q["sellUsd"] for q in report["exitQuotes"]] == [100, 1000, 10000]
                if name == "wsol":
                    assert report["assessment"]["status"] == "OBSERVE"
                for q in report["exitQuotes"]:
                    if q["status"] == "available":
                        assert q["outputUsdc"] > 0
                    else:
                        assert q["reason"] and q["outputUsdc"] is None
                results["tokens"][name] = {
                    "mint": mint, "inspectedAt": report["inspectedAt"],
                    "status": report["assessment"]["status"],
                    "poolCount": report["metrics"]["poolCount"],
                    "baseTokenPoolCount": report["metrics"]["baseTokenPoolCount"],
                    "primaryPool": next((p for p in report["pools"] if p["isBaseTokenPool"]), report["pools"][0]),
                    "turnover": report["metrics"]["volumeToLiquidity"],
                    "exitQuotes": report["exitQuotes"],
                    "snapshotStorage": report["snapshotStorage"],
                }
                save("live-results.json", results)
                print(f"{name}: {report['assessment']['status']}, {report['metrics']['poolCount']} pools; "
                      f"quotes {[q['status'] for q in report['exitQuotes']]}", flush=True)
            results["finishedAt"] = now()
            save("live-results.json", results)
        finally:
            if server.poll() is None:
                os.killpg(server.pid, signal.SIGTERM)
                try:
                    server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(server.pid, signal.SIGKILL)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        save("live-failure.json", {"failedAt": now(), "reason": str(error)})
        raise
