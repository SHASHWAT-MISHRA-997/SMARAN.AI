"""Devanagari requests reach the same router as Hinglish ones (app.act_translit)."""
from app.act import classify
from app.act_translit import is_devanagari, romanise, variants


def test_informal_spelling_drops_the_unspoken_vowel():
    assert romanise("बंद करो") == "band karo"            # end of a word
    assert romanise("सकते हैं") == "sakte hain"          # VC_CV inside a word
    assert romanise("बदलो") == "badlo"
    assert romanise("कमल") == "kamal"                    # kept where it is spoken


def test_long_vowels_are_tried_both_ways():
    assert "gana bajao" in variants("गाना बजाओ")
    assert "chalu karo" in " ".join(variants("चालू करो"))


def test_a_devanagari_request_is_done_and_keeps_the_users_words():
    assert classify("कैलकुलेटर खोलो") == {"kind": "computer", "task": "कैलकुलेटर खोलो"}


def test_a_devanagari_question_is_still_answered():
    assert classify("कैलकुलेटर कैसे खोलते हैं") is None
    assert classify("भारत की राजधानी क्या है") is None


def test_latin_text_is_untouched():
    assert not is_devanagari("calculator kholo")
    assert classify("calculator kholo")["kind"] == "computer"
    assert classify("what is ram") is None
