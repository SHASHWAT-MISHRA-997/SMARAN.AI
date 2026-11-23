"""Photographic realism for pictures and video frames.

Pictures of people, animals and birds came out blurred, with wrong poses and
faces, and robots looked like toys (owner, 2026-11-23). Part of that was the
model (FLUX.1-schnell at 4 steps - see cloud_media for the better default);
part was the prompt: a diffusion model draws what the words suggest, and
"a robot in a warehouse" suggests a cartoon as readily as a photograph.

So the prompt gets what a photographer and a product designer would say,
matched to what is in it: for living beings real anatomy, skin, fur or
feathers, expression and posture; for machines real materials, engineering
detail and scale; and for every photo a real camera, lens and light. Nothing
is added to a prompt that already asks for a style (cartoon, anime, sketch,
watercolour, 3D render, logo, icon...) - that is the person's choice.
"""
from __future__ import annotations

import re

_STYLED = re.compile(
    r"\b(cartoon|anime|manga|comic|chibi|pixar|disney|sketch|drawing|line art|watercolou?r|oil painting|painting|"
    r"illustration|vector|flat design|logo|icon|clip ?art|pixel art|3d render|low poly|isometric|infographic|"
    r"diagram|poster design|sticker|emoji|doodle|minimalist art|abstract)\b", re.I)
_PEOPLE = re.compile(
    r"\b(man|men|woman|women|person|people|boy|girl|child|children|kid|baby|lady|gentleman|worker|workers|engineer|"
    r"doctor|nurse|student|teacher|farmer|crowd|family|couple|portrait|face|selfie|model|dancer|player|athlete|"
    r"soldier|police|chef|operator|technician|employee|team|human|humans|aadmi|aurat|ladka|ladki|bachcha|log)\b", re.I)
_ANIMALS = re.compile(
    r"\b(dog|puppy|cat|kitten|lion|tiger|leopard|elephant|horse|cow|buffalo|goat|sheep|camel|monkey|deer|bear|wolf|"
    r"fox|rabbit|squirrel|animal|animals|wildlife|pet|bird|birds|parrot|peacock|eagle|owl|sparrow|crow|pigeon|"
    r"hen|duck|swan|flamingo|kingfisher|fish|butterfly|insect|snake|turtle)\b", re.I)
_MACHINES = re.compile(
    r"\b(robot|robots|robotic|amr|agv|cobot|drone|machine|machinery|cnc|lathe|conveyor|forklift|vehicle|truck|car|"
    r"bike|motorcycle|engine|factory|plant|warehouse automation|arm|gripper|manipulator|humanoid|android|cyborg|"
    r"mech|exoskeleton|automation|production line|assembly line)\b", re.I)

CAMERA = ("photorealistic photograph, shot on a full-frame camera, natural lighting, accurate colours, "
          "fine real-world detail and texture, sharp focus, realistic depth of field, professional photography")
PEOPLE = ("anatomically correct people with natural proportions and correctly formed hands and fingers, "
          "natural relaxed posture, believable facial expression, detailed realistic skin texture with pores, "
          "sharp clear eyes, real hair strands, real clothing fabric and folds, 85mm portrait lens look")
ANIMALS = ("anatomically accurate animal with natural pose and proportions, detailed individual fur or feathers, "
           "sharp clear eyes with catchlight, behaving naturally in a real habitat, wildlife photography telephoto look")
MACHINES = ("real industrial engineering, production-grade hardware made of brushed aluminium, steel and "
            "engineering plastics, visible fasteners, cables, sensors and safety markings, correct real-world scale "
            "next to people and shelves, subtle wear and reflections, commercial product photography, "
            "not a toy, not a cartoon, not plastic-looking")
SCENE = "believable real environment with coherent perspective and lighting, uncluttered composition"


def styled(prompt: str) -> bool:
    """True when the person asked for a style other than a photograph."""
    return bool(_STYLED.search(prompt or ""))


def enrich(prompt: str) -> str:
    """The prompt with photographic and anatomical guidance for what it shows.
    Unchanged when it already asks for an art style, or already says these things."""
    text = (prompt or "").strip()
    if not text or styled(text) or "photorealistic photograph, shot on a full-frame camera" in text:
        return text
    parts = [text.rstrip(". ")]
    if _PEOPLE.search(text):
        parts.append(PEOPLE)
    if _ANIMALS.search(text):
        parts.append(ANIMALS)
    if _MACHINES.search(text):
        parts.append(MACHINES)
    parts.append(SCENE)
    parts.append(CAMERA)
    return ". ".join(parts)[:1500]


def needs_strong_model(prompt: str) -> bool:
    """People, animals or machines in a photo: the weak backup engine draws
    blurred, crooked faces and toy robots, so these must not fall back to it."""
    if styled(prompt):
        return False
    return bool(_PEOPLE.search(prompt) or _ANIMALS.search(prompt) or _MACHINES.search(prompt))
