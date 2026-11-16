"""A bridge plugin whose program is not installed is not "active".

google-agents-cli and Strix read "active" on a PC without agents-cli or
strix, so every tool they listed failed when used (2026-11-16)."""
from app import plugin_system


class _Bridge:
    INSTALL = {"runner": "npm", "args": ["install", "-g", "x"], "program": "smaran-surely-not-installed-xyz"}


class _Present:
    INSTALL = {"runner": "npm", "args": [], "program": "python"}


class _Plain:
    pass


def test_missing_program_is_named():
    assert plugin_system._missing_program(_Bridge()) == "smaran-surely-not-installed-xyz"


def test_installed_program_and_plain_plugins_pass():
    assert plugin_system._missing_program(_Present()) == ""
    assert plugin_system._missing_program(_Plain()) == ""
    assert plugin_system._missing_program(None) == ""
