"""SMARAN Code makes real files and folders, the way they should be on disk.

Found running the agent with qwen2.5-coder:7b on "make a demo folder with
index.html" (2026-11-21): the HTML was saved XML-escaped, there was no tool to
make a folder, listing "." found nothing, and Undo left created folders.
"""
import os

from app.agent import checkpoints
from app.agent.loop import parse_tool_call
from app.agent import tools as toolbox


def test_escaped_html_is_written_as_html():
    call = parse_tool_call('<tool_call name="write_file"><path>a.html</path>'
                           '<content>&lt;h1 class="x"&gt;Hi &amp; bye&lt;/h1&gt;</content></tool_call>')
    assert call["arguments"]["content"] == '<h1 class="x">Hi & bye</h1>'


def test_real_html_that_shows_an_entity_is_left_alone():
    call = parse_tool_call('<tool_call name="write_file"><path>a.html</path>'
                           '<content><p>Type &lt;b&gt; for bold</p></content></tool_call>')
    assert call["arguments"]["content"] == "<p>Type &lt;b&gt; for bold</p>"


def test_create_folder_is_a_tool_and_stays_inside(tmp_path):
    assert "create_folder" in toolbox.TOOLS
    workspace = toolbox.workspace_for(str(tmp_path))
    assert "Created folder" in toolbox.create_folder(workspace, "site/assets")
    assert (tmp_path / "site" / "assets").is_dir()
    try:
        toolbox.create_folder(workspace, "../escape")
        escaped = True
    except Exception:  # noqa: BLE001 - refused, as it should be
        escaped = False
    assert not escaped and not (tmp_path.parent / "escape").exists()


def test_listing_the_project_root(tmp_path):
    (tmp_path / "demo").mkdir()
    (tmp_path / "demo" / "index.html").write_text("<p>x</p>")
    (tmp_path / "demo2.txt").write_text("y")
    workspace = toolbox.workspace_for(str(tmp_path))
    for root in (".", "./", ""):
        assert "demo/index.html" in toolbox.list_files(workspace, root)
    only = toolbox.list_files(workspace, "demo")
    assert "demo/index.html" in only and "demo2.txt" not in only


def test_undo_removes_what_the_run_made_and_keeps_the_rest(tmp_path):
    run = "pytest-undo-folders-01"
    root = str(tmp_path)
    try:
        checkpoints.remember(run, root, os.path.join(root, "app"), is_folder=True)
        os.makedirs(os.path.join(root, "app"))
        checkpoints.remember(run, root, os.path.join(root, "app", "a.txt"))
        (tmp_path / "app" / "a.txt").write_text("made by the run")
        (tmp_path / "mine").mkdir()
        checkpoints.remember(run, root, os.path.join(root, "mine"), is_folder=True)
        checkpoints.undo(run)
        assert sorted(os.listdir(root)) == ["mine"]
    finally:
        import shutil
        shutil.rmtree(checkpoints._dir(run), ignore_errors=True)
