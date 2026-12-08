"""
Runs the headless-browser XSS check (tests/frontend_xss_check.js).

Skipped when Node.js or the `playwright` npm package is not installed.
"""
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).with_name("frontend_xss_check.js")


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_api_text_is_rendered_as_text_not_html():
    proc = subprocess.run(["node", str(SCRIPT)], capture_output=True, text=True, timeout=120)
    if proc.returncode == 2:
        pytest.skip(f"headless browser unavailable: {proc.stderr.strip()[:200]}")
    assert proc.returncode == 0, proc.stdout + proc.stderr
