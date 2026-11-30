"""Exercise deployment failure paths without touching Docker or a real database."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("deploy.sh")
IMAGE = "ghcr.io/ubclaunchpad/chalkline@sha256:" + "a" * 64
PREVIOUS = "ghcr.io/ubclaunchpad/chalkline@sha256:" + "b" * 64

STUB = r'''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
tool = Path(sys.argv[0]).name
args = sys.argv[1:]
with open(os.environ['COMMAND_LOG'], 'a') as log:
    log.write(json.dumps([tool, *args]) + '\n')
failure = os.environ.get('FAIL_AT', '')
if tool == 'git':
    if 'rev-parse' in args: print('c' * 40)
    if 'status' in args and failure == 'dirty': print(' M compose.deploy.yaml')
elif tool == 'docker':
    if args[:2] == ['image', 'inspect']:
        print(('d' if failure == 'revision' else 'c') * 40)
    elif args[0] == 'exec':
        if failure == 'backup': sys.exit(1)
        print('temporary database backup')
    elif args[0] == 'compose':
        if failure == 'validate' and 'validate' in args: sys.exit(1)
        if failure == 'migrate' and 'migrate' in args: sys.exit(1)
        for operation in ['pull', 'run', 'up', 'exec']:
            if operation in args and failure == operation: sys.exit(1)
'''


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        tools = self.root / "bin"
        tools.mkdir()
        for name in ("docker", "git", "flock", "sleep"):
            executable = tools / name
            executable.write_text(STUB)
            executable.chmod(0o755)
        self.database_env = self.root / "staging.env"
        self.database_env.write_text("DATABASE_URL=unused-test-value\n")
        self.deploy_env = self.root / "deploy.env"
        self.deploy_env.write_text("SITE_ADDRESS=localhost\n")
        self.state = self.root / "releases"
        self.state.mkdir()
        (self.state / "current.env").write_text(f"APP_IMAGE={PREVIOUS}\n")
        self.log = self.root / "commands.jsonl"
        self.env = {
            **os.environ,
            "PATH": str(tools) + os.pathsep + os.environ["PATH"],
            "DATABASE_ENV_FILE": str(self.database_env),
            "DEPLOY_ENV_FILE": str(self.deploy_env),
            "DEPLOY_STATE_DIR": str(self.state),
            "COMMAND_LOG": str(self.log),
        }

    def deploy(self, image=IMAGE, failure=""):
        return subprocess.run(
            ["bash", str(SCRIPT), image],
            env={**self.env, "FAIL_AT": failure},
            capture_output=True, text=True,
        )

    def commands(self):
        if not self.log.exists():
            return []
        return [json.loads(line) for line in self.log.read_text().splitlines()]

    def assert_previous_preserved(self):
        self.assertEqual((self.state / "current.env").read_text(), f"APP_IMAGE={PREVIOUS}\n")

    def test_success_backs_up_and_migrates_before_replacing_app(self):
        result = self.deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        commands = self.commands()
        backup = next(i for i, cmd in enumerate(commands) if cmd[:2] == ["docker", "exec"])
        migrate = next(i for i, cmd in enumerate(commands) if "run" in cmd and "migrate" in cmd)
        replace = next(i for i, cmd in enumerate(commands) if "up" in cmd)
        self.assertLess(backup, migrate)
        self.assertLess(migrate, replace)
        self.assertEqual((self.state / "previous.env").read_text(), f"APP_IMAGE={PREVIOUS}\n")
        self.assertEqual((self.state / "current.env").read_text(), f"APP_IMAGE={IMAGE}\n")
        backups = list((self.state / "backups").glob("*.dump"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].stat().st_mode & 0o777, 0o600)

    def test_rejects_mutable_or_malformed_image_before_docker(self):
        for image in ("chalkline:latest", "ghcr.io/ubclaunchpad/chalkline@sha256:abc", "--help"):
            with self.subTest(image=image):
                self.assertNotEqual(self.deploy(image=image).returncode, 0)
                self.assertEqual(self.commands(), [])

    def test_missing_settings_stops_before_docker(self):
        self.database_env.unlink()
        self.assertNotEqual(self.deploy().returncode, 0)
        self.assertEqual(self.commands(), [])

    def test_preflight_failures_do_not_replace_app(self):
        for failure in ("pull", "revision", "dirty", "validate", "backup", "migrate"):
            with self.subTest(failure=failure):
                self.log.write_text("")
                self.assertNotEqual(self.deploy(failure=failure).returncode, 0)
                self.assertFalse(any("up" in cmd for cmd in self.commands()))
                self.assert_previous_preserved()

    def test_failed_health_does_not_record_success(self):
        result = self.deploy(failure="exec")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("health check failed", result.stderr)
        self.assert_previous_preserved()
        self.assertFalse((self.state / "previous.env").exists())


if __name__ == "__main__":
    unittest.main()
