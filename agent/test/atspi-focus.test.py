"""Test the final focus check against a synthetic AT-SPI frame list."""

import ast
from pathlib import Path
import re
import unittest


class ActiveFrameTest(unittest.TestCase):
    editor = ("1.0", "Editor", {"title": "Practice notes", "active": True})
    request = {
        "frame_path": "1.0",
        "frame_app": "Editor",
        "frame_title": "Practice notes",
        "ignored_active_apps": ["gjs"],
        "permission_app": "^xdg-desktop-portal$",
        "permission_title": "screen sharing",
    }

    def check(self, windows):
        source = Path(__file__).resolve().parents[1] / "src/main/agent/a11y/atspi_helper.py"
        tree = ast.parse(source.read_text(encoding="utf-8"))
        function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "active_requested_frame")
        scope = {"frames": lambda: windows, "name_of": lambda frame: frame["title"], "states": lambda frame: frame, "re": re}
        exec(compile(ast.Module(body=[function], type_ignores=[]), str(source), "exec"), scope)
        return scope["active_requested_frame"](self.request)

    def test_ordinary_ignored_app_does_not_compete_for_focus(self):
        self.assertEqual(self.check([self.editor, ("2.0", "gjs", {"title": "Desktop", "active": True})]), self.editor)

    def test_a_second_active_window_invalidates_focus(self):
        self.assertIsNone(self.check([self.editor, ("2.0", "Other", {"title": "Other window", "active": True})]))

    def test_an_active_permission_dialog_cannot_be_ignored(self):
        self.assertIsNone(self.check([self.editor, ("2.0", "gjs", {"title": "Screen sharing", "active": True})]))


if __name__ == "__main__":
    unittest.main()
