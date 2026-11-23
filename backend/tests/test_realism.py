"""Photographic guidance for people, animals and machines (app/realism.py)."""
from app import realism


def test_people_animals_and_machines_get_their_own_guidance():
    p = realism.enrich("An engineer inspecting a robot arm in a factory")
    assert "anatomically correct people" in p and "real industrial engineering" in p and "photorealistic" in p
    a = realism.enrich("A tiger walking through a forest")
    assert "fur or feathers" in a and "anatomically correct people" not in a


def test_a_chosen_style_is_left_alone():
    for prompt in ("A cartoon robot waving", "Watercolour of a Varanasi ghat", "Logo for a robotics startup",
                   "3D render of a drone", "Anime girl in a garden"):
        assert realism.enrich(prompt) == prompt


def test_robots_are_never_asked_to_look_like_toys():
    p = realism.enrich("An autonomous mobile robot carrying boxes")
    assert "not a toy" in p


def test_enrich_is_idempotent():
    once = realism.enrich("A doctor with a patient")
    assert realism.enrich(once) == once


def test_needs_strong_model_for_people_animals_machines():
    from app import realism
    assert realism.needs_strong_model("A woman engineer smiling in a factory")
    assert realism.needs_strong_model("A tiger walking through grass")
    assert not realism.needs_strong_model("A watercolor painting of a woman")
    assert not realism.needs_strong_model("An empty mountain lake at dawn")
