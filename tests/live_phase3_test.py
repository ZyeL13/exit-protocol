"""Offline regressions for the coordinator runner: all HTTP reads are mocked."""
import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch
import urllib.error
import urllib.parse

import supabase_read

spec = importlib.util.spec_from_file_location("live_phase3", Path(__file__).with_name("live-phase3.py"))
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class Clock:
    def __init__(self):
        self.value = 0.0

    def perf_counter(self):
        return self.value

    def sleep(self, seconds):
        self.value += seconds


class SnapshotPollingTest(unittest.TestCase):
    def test_polls_exact_mint_and_time_until_the_row_lands(self):
        clock = Clock()
        row = {"id": 12, "token_address": "fixture-mint", "inspected_at": "2026-12-08T12:00:00Z"}
        with patch.object(runner, "time", clock), patch.object(runner, "read_rows", side_effect=[[], [row]]) as read:
            result = runner.wait_for_snapshot(row["token_address"], row["inspected_at"])
        self.assertEqual(result["status"], "stored")
        self.assertEqual(result["attempts"], 2)
        self.assertEqual(result["pollWallMs"], 250)
        for call in read.call_args_list:
            table, query = call.args
            self.assertEqual(table, "token_snapshots")
            self.assertEqual(query["token_address"], "eq.fixture-mint")
            self.assertEqual(query["inspected_at"], "eq.2026-12-08T12:00:00Z")
            self.assertEqual(query["limit"], "1")
            self.assertGreater(call.kwargs["timeout"], 0)
            self.assertLessEqual(call.kwargs["timeout"], 3)

    def test_absent_row_fails_at_the_bounded_deadline(self):
        clock = Clock()
        with patch.object(runner, "time", clock), patch.object(runner, "read_rows", return_value=[]):
            with self.assertRaisesRegex(AssertionError, r"did not land within 10s.*row was absent.*snapshot after"):
                runner.wait_for_snapshot("fixture-mint", "fixture-time")
        self.assertEqual(clock.value, 10)

    def test_read_failures_retry_without_leaking_error_details(self):
        clock = Clock()
        with patch.object(runner, "time", clock), patch.object(runner, "read_rows", side_effect=RuntimeError("placeholder-private-detail")):
            with self.assertRaises(AssertionError) as failure:
                runner.wait_for_snapshot("fixture-mint", "fixture-time", timeout=1)
        self.assertIn("last read failed", str(failure.exception))
        self.assertNotIn("placeholder-private-detail", str(failure.exception))
        self.assertEqual(clock.value, 1)

    def test_read_helper_uses_only_get_and_env_configuration(self):
        row = {"id": 12}
        with patch.dict(supabase_read.os.environ, {"SUPABASE_URL": "https://fixture.invalid", "SUPABASE_SERVICE_ROLE_KEY": "placeholder"}, clear=True), \
                patch.object(supabase_read.urllib.request, "urlopen", return_value=io.BytesIO(json.dumps([row]).encode())) as request:
            self.assertEqual(supabase_read.read_rows("token_snapshots", {"token_address": "eq.fixture", "inspected_at": "eq.time+00:00"}, timeout=2), [row])
        req = request.call_args.args[0]
        self.assertEqual(req.get_method(), "GET")
        self.assertIsNone(req.data)
        self.assertEqual(req.get_header("Apikey"), "placeholder")
        self.assertEqual(urllib.parse.parse_qs(urllib.parse.urlsplit(req.full_url).query), {"token_address": ["eq.fixture"], "inspected_at": ["eq.time+00:00"]})
        self.assertEqual(request.call_args.kwargs["timeout"], 2)

    def test_read_helper_does_not_reflect_http_error_bodies(self):
        error = urllib.error.HTTPError("https://fixture.invalid", 403, "placeholder-private-detail", {}, io.BytesIO(b"placeholder-private-detail"))
        with patch.dict(supabase_read.os.environ, {"SUPABASE_URL": "https://fixture.invalid", "SUPABASE_SERVICE_ROLE_KEY": "placeholder"}, clear=True), \
                patch.object(supabase_read.urllib.request, "urlopen", side_effect=error):
            with self.assertRaisesRegex(RuntimeError, r"^Supabase read failed \(HTTP 403\)\.$"):
                supabase_read.read_rows("token_snapshots", {}, timeout=1)


if __name__ == "__main__":
    unittest.main()
