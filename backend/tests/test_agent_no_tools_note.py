"""The "did not read, change or run anything" note is for project work only.

Found in QA: asking SMARAN Code "Reply with just the word PONG" got the right
answer followed by a warning that it had not used its tools, which read as a
failure for a question that needed none."""
from app.agent.loop import _asks_for_workspace_work


def test_plain_questions_get_no_note():
    for task in ("Reply with just the word PONG", "What is 2 + 2?",
                 "Hello, how are you?", "Explain recursion in one line"):
        assert not _asks_for_workspace_work(task), task


def test_project_work_still_gets_the_note():
    for task in ("Fix the login bug", "Add a README to this project",
                 "Run the tests", "Refactor main.py", "Create a file called notes.txt",
                 "What does the code in this repo do?"):
        assert _asks_for_workspace_work(task), task


def test_empty_task_is_not_project_work():
    assert not _asks_for_workspace_work("")
    assert not _asks_for_workspace_work(None)
