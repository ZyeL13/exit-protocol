"""Read-only Supabase helper for coordinator runners; configuration is env-only."""
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request


def read_rows(table, query, *, timeout):
    if not re.fullmatch(r"[a-z_]+", table):
        raise ValueError("Invalid Supabase table name.")
    base = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not base or not key:
        raise RuntimeError("Supabase read configuration is missing from the process environment.")
    request = urllib.request.Request(
        base.rstrip("/") + "/rest/v1/" + table + "?" + urllib.parse.urlencode(query),
        method="GET",
        headers={"Accept": "application/json", "Accept-Profile": "public", "apikey": key, "Authorization": "Bearer " + key},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            rows = json.load(response)
    except urllib.error.HTTPError as error:
        status = error.code
        error.close()
        raise RuntimeError(f"Supabase read failed (HTTP {status}).") from None
    except (OSError, ValueError):
        # Do not expose upstream bodies, request headers, or credential values.
        raise RuntimeError("Supabase read failed or timed out.") from None
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise RuntimeError("Supabase read returned an unexpected row shape.")
    return rows
