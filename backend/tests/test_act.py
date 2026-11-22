"""Chat and Speak do what is asked, instead of explaining how (app/act.py)."""
import pytest

from app.act import classify


@pytest.mark.parametrize("text", [
    "calculator kholo", "chrome kholo aur gmail open karo", "youtube pe arijit singh ke gaane chalao",
    "downloads folder kholo", "mere resume ki file dhoondo", "notepad kholo aur usme hello likho",
    "wifi band karo", "volume kam karo", "screenshot lo", "settings mein bluetooth kholo",
    "whatsapp kholo", "google pe best laptop under 50000 search karo", "open spotify and play some lofi",
    "can you open chrome for me", "kya tum chrome khol sakte ho", "write hello world in notepad",
    "windows settings kholo", "brightness badhao", "mere desktop par ek naya folder banao",
    "type my name in the search bar",
])
def test_things_to_do_on_the_computer(text):
    assert classify(text)["kind"] == "computer", text


@pytest.mark.parametrize("text,action", [
    ("is chat ko delete karo", "delete_chat"), ("delete this chat", "delete_chat"),
    ("saari history clear karo", "clear_history"), ("clear all chat history", "clear_history"),
    ("nayi chat shuru karo", "new_chat"), ("web search on karo", "web_on"), ("turn off web search", "web_off"),
    ("dark mode on karo", "theme_dark"), ("switch to light theme", "theme_light"),
    ("settings kholo", "open_settings"), ("smaran ki voice settings kholo", "open_settings"),
])
def test_smaran_controls(text, action):
    got = classify(text)
    assert got and got["kind"] == "app" and got["action"] == action, (text, got)


def test_settings_tab_is_picked():
    assert classify("smaran ki voice settings kholo")["tab"] == "voice"
    assert classify("open the telegram settings in smaran")["tab"] == "gateway"


@pytest.mark.parametrize("text", [
    "ek portfolio website banao", "build me a landing page for my bakery", "mere liye ek website bana do",
])
def test_build_a_website(text):
    assert classify(text)["kind"] == "build", text


@pytest.mark.parametrize("text", [
    "what is the capital of france", "chrome kaise kholte hain", "how do I open task manager",
    "write a poem about rain", "ek kahani likho", "explain recursion", "hello", "kya haal hai",
    "steps to change wallpaper", "generate an image of a cat", "who made you",
    "what is the best laptop under 50000",
])
def test_questions_are_answered_not_done(text):
    assert classify(text) is None, text


@pytest.mark.parametrize("text", [
    "what is a search engine", "find the derivative of x squared", "search engine kya hota hai",
    "is it safe to delete temp files?", "what does open source mean", "where can I download python?",
    "play is a verb, right?", "why does my laptop restart?", "set theory explain karo",
    "send me a summary of world war 2", "open source vs closed source", "who should I send this email to?",
])
def test_words_that_look_like_commands_in_questions(text):
    assert classify(text) is None, text


@pytest.mark.parametrize("text", [
    "can you open chrome?", "could you please search for flights to goa", "kya aap youtube khol sakte ho?",
    "hey smaran, open notepad", "please take a screenshot", "show me my downloads",
])
def test_polite_requests_are_still_done(text):
    assert classify(text)["kind"] == "computer", text


@pytest.mark.parametrize("text", [
    "whatsapp ki chat delete karo", "chrome settings kholo", "open chrome settings", "telegram ki history clear karo",
    "browser history clear karo", "delete my chrome history", "phone settings kholo",
])
def test_another_programs_settings_or_history_are_not_smarans(text):
    assert classify(text)["kind"] == "computer", text


@pytest.mark.parametrize("text,action", [
    ("smaran ki history clear karo", "clear_history"), ("history clear kar do", "clear_history"),
    ("settings mein jao", "open_settings"), ("open settings", "open_settings"),
])
def test_smaran_controls_in_either_word_order(text, action):
    got = classify(text)
    assert got and got["kind"] == "app" and got["action"] == action, (text, got)


@pytest.mark.parametrize("text", [
    "battery kitni hai", "is wifi connected?", "what time is it", "kitne baje hain",
    "which windows version do i have", "how much ram does my pc have",
])
def test_questions_about_this_pc_are_read_from_it(text):
    assert classify(text)["kind"] == "computer", text


@pytest.mark.parametrize("text", ["what is ram", "time management tips", "what is the capital of france"])
def test_general_questions_stay_with_chat(text):
    assert classify(text) is None, text


@pytest.mark.parametrize("text", ["remind me in 5 minutes to drink water", "reminder set karo 6 baje",
                                  "kal subah yaad dilana"])
def test_reminders_stay_with_smaran(text):
    assert classify(text) is None, text


@pytest.mark.parametrize("text,task", [
    ("PC par calculator kholo", "calculator kholo"), ("open notepad on my pc", "open notepad"),
    ("mere laptop par chrome kholo", "chrome kholo"), ("calculator kholo", "calculator kholo"),
])
def test_which_device_is_not_part_of_the_task(text, task):
    assert classify(text)["task"] == task


def test_a_date_inside_a_question_about_a_file_is_not_the_clock():
    from app import act, pc_direct
    assert act._classify("From the attached note: what is the launch date, who owns the budget?") is None
    assert pc_direct.asked_facts("what is the release date of GTA 6") == []
    assert pc_direct.asked_facts("what is the time complexity of quicksort") == []
    assert pc_direct.asked_facts("aaj ki date aur time batao") == ["datetime"]
    assert pc_direct.asked_facts("what time is it?") == ["datetime"]
