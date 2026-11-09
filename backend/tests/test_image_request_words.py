"""Reading what a picture request asks for - its size and shape - out of the
words, for chat's "make an image". (The rest of the old image-quality tests
covered the on-device engine, removed on 2026-11-09.)"""

import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app.local_image import read_image_options  # noqa: E402


@pytest.mark.parametrize("prompt,target", [
    ("make a 4K image of a snow leopard", "4K"),
    ("QHD wallpaper of a neon city", "QHD"),
    ("an 8K photo of a temple", "8K"),
    ("HD picture of a forest", "HD"),
    ("a UHD image of the sea", "4K"),
])
def test_a_requested_size_is_read(prompt, target):
    _, _, found = read_image_options(prompt)
    assert found == target


@pytest.mark.parametrize("prompt,aspect", [
    ("portrait photo of a temple", "9:16"),
    ("landscape image of mountains at dawn", "16:9"),
    ("square picture of a coin", "1:1"),
])
def test_a_requested_shape_is_read(prompt, aspect):
    _, found, _ = read_image_options(prompt)
    assert found == aspect


UNTOUCHED = [
    # The subject, not the orientation - and deleting the word would remove
    # the thing being asked for before the model ever sees it.
    "a portrait of a woman",
    "a photo of a mountain landscape",
    "a painting of a wide valley",
    "a square table in a sunlit room",
]


@pytest.mark.parametrize("prompt", UNTOUCHED)
def test_ordinary_words_are_not_read_as_instructions(prompt):
    text, aspect, target = read_image_options(prompt)
    assert (aspect, target) == (None, None), "%r read as %r/%r" % (prompt, aspect, target)
    assert text == prompt, "%r was altered to %r" % (prompt, text)


def test_the_recognised_words_are_removed_from_the_prompt():
    """Left in, the model is asked to draw the text "4K"."""
    text, _, target = read_image_options("a 4K image of a snow leopard")
    assert target == "4K"
    assert "4K" not in text and "4k" not in text
    assert "snow leopard" in text


def test_nothing_stated_means_nothing_invented():
    assert read_image_options("draw a cat") == ("draw a cat", None, None)


def test_an_empty_prompt_does_not_crash():
    assert read_image_options("") == ("", None, None)
    assert read_image_options(None) == ("", None, None)
