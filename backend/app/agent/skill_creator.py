"""Autonomous skill creation from successful agent sessions.

After the agent completes a complex multi-step task, this module extracts
reusable patterns into skill definitions. Skills are stored both in the
memory database and as markdown files that can be loaded on startup.

Inspired by Hermes Agent's self-improving skill loop and compatible with
the agentskills.io open standard format.
"""

from __future__ import annotations

import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger("agent.skill_creator")

# Where auto-generated skills are saved
_SKILLS_DIR = os.path.join(
    os.getenv("DATA_DIR", os.path.join(os.path.dirname(__file__), "..", "..", "data")),
    "skills", "auto",
)


def _sanitize_name(name: str) -> str:
    """Turn a skill name into a safe filename."""
    safe = re.sub(r"[^\w\s-]", "", name.lower().strip())
    return re.sub(r"[\s]+", "_", safe)[:60]


class SkillDefinition:
    """A reusable skill extracted from an agent session."""

    def __init__(self, name: str, description: str, steps: List[str],
                 triggers: List[str], tags: Optional[List[str]] = None,
                 version: str = "1.0"):
        self.name = name
        self.description = description
        self.steps = steps
        self.triggers = triggers
        self.tags = tags or []
        self.version = version
        self.created_at = time.time()
        self.usage_count = 0

    def to_markdown(self) -> str:
        """Convert to agentskills.io compatible markdown format."""
        frontmatter = (
            f"---\n"
            f"name: \"{self.name}\"\n"
            f"description: \"{self.description}\"\n"
            f"version: \"{self.version}\"\n"
            f"triggers:\n"
        )
        for trigger in self.triggers:
            frontmatter += f"  - \"{trigger}\"\n"
        if self.tags:
            frontmatter += "tags:\n"
            for tag in self.tags:
                frontmatter += f"  - \"{tag}\"\n"
        frontmatter += "---\n\n"

        body = f"# {self.name}\n\n{self.description}\n\n## Steps\n\n"
        for i, step in enumerate(self.steps, 1):
            body += f"{i}. {step}\n"

        return frontmatter + body

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "steps": self.steps,
            "triggers": self.triggers,
            "tags": self.tags,
            "version": self.version,
            "created_at": self.created_at,
            "usage_count": self.usage_count,
        }

    @classmethod
    def from_dict(cls, data: Dict) -> "SkillDefinition":
        skill = cls(
            name=data["name"],
            description=data["description"],
            steps=data.get("steps", []),
            triggers=data.get("triggers", []),
            tags=data.get("tags", []),
            version=data.get("version", "1.0"),
        )
        skill.created_at = data.get("created_at", time.time())
        skill.usage_count = data.get("usage_count", 0)
        return skill


class SkillCreator:
    """Creates, saves, and manages auto-generated skills."""

    def __init__(self, skills_dir: str = ""):
        self.skills_dir = skills_dir or _SKILLS_DIR
        # Its own folder: only the default one used to be made, so a creator
        # given another folder failed on its first save.
        os.makedirs(self.skills_dir, exist_ok=True)

    @property
    def drafts_dir(self) -> str:
        return os.path.join(self.skills_dir, "drafts")

    def _draft_path(self, name: str) -> str:
        safe = _sanitize_name(name)
        if not safe:
            raise ValueError("A skill needs a name.")
        return os.path.join(self.drafts_dir, safe + ".json")

    def create_skill(self, name: str, description: str,
                     steps: List[str], triggers: List[str],
                     tags: Optional[List[str]] = None, draft: bool = False) -> SkillDefinition:
        """Create and save a new skill.

        `draft`: a skill an agent wrote for itself waits for the person
        (Plugins & Skills -> Skills to review) and is not used until it is
        published. Learned skills go into every later agent prompt, so one
        written because a web page steered the model must not take effect on
        its own."""
        skill = SkillDefinition(
            name=name, description=description,
            steps=steps, triggers=triggers, tags=tags,
        )
        if draft:
            os.makedirs(self.drafts_dir, exist_ok=True)
            path = self._draft_path(name)
            with open(path, "w", encoding="utf-8") as f:
                json.dump({**skill.to_dict(), "drafted_at": time.time()}, f, ensure_ascii=False, indent=1)
            skill.filepath = path
            skill.draft = True
            logger.info("Drafted skill for review: %s", name)
            return skill

        # Save as markdown file
        filename = _sanitize_name(name) + ".md"
        filepath = os.path.join(self.skills_dir, filename)
        with open(filepath, "w", encoding="utf-8") as f:
            f.write(skill.to_markdown())
        skill.filepath = filepath

        # Also save to memory database
        from app.agent.memory import get_memory
        memory = get_memory()
        memory.save_skill(name, description, steps, triggers)
        memory.store(
            content=f"Learned skill: {name} — {description}",
            category="skill_created",
            metadata=skill.to_dict(),
            importance=5,
        )

        logger.info("Created skill: %s (%s)", name, filepath)
        return skill

    def improve_skill(self, name: str, feedback: str,
                      new_steps: Optional[List[str]] = None) -> Optional[SkillDefinition]:
        """Improve an existing skill based on usage feedback."""
        from app.agent.memory import get_memory
        memory = get_memory()

        existing = None
        for skill in memory.get_skills():
            if skill["name"] == name:
                existing = skill
                break

        if not existing:
            logger.warning("Skill %r not found for improvement", name)
            return None

        steps = new_steps or existing["steps"]
        description = existing["description"]
        if feedback:
            description += f" (Improved: {feedback})"

        # Bump version
        old_version = existing.get("version", "1.0")
        try:
            major, minor = old_version.split(".")
            new_version = f"{major}.{int(minor) + 1}"
        except (ValueError, AttributeError):
            new_version = "1.1"

        improved = SkillDefinition(
            name=name,
            description=description,
            steps=steps,
            triggers=existing.get("triggers", []),
            tags=existing.get("tags", []),
            version=new_version,
        )

        # Overwrite the file
        filename = _sanitize_name(name) + ".md"
        filepath = os.path.join(self.skills_dir, filename)
        with open(filepath, "w", encoding="utf-8") as f:
            f.write(improved.to_markdown())

        # Update in memory
        memory.save_skill(name, improved.description, steps, improved.triggers)
        memory.store(
            content=f"Improved skill: {name} v{new_version} — {feedback}",
            category="skill_improved",
            importance=3,
        )

        logger.info("Improved skill: %s → v%s", name, new_version)
        return improved

    def drafts(self) -> List[Dict[str, Any]]:
        """Skills waiting for the person's review, newest first."""
        out = []
        if os.path.isdir(self.drafts_dir):
            for filename in os.listdir(self.drafts_dir):
                if filename.endswith(".json"):
                    try:
                        with open(os.path.join(self.drafts_dir, filename), encoding="utf-8") as f:
                            data = json.load(f)
                        out.append({**data, "status": "draft"})
                    except (OSError, ValueError):
                        continue
        return sorted(out, key=lambda d: d.get("drafted_at", 0), reverse=True)

    def publish(self, name: str, steps: Optional[List[str]] = None, description: Optional[str] = None) -> SkillDefinition:
        """A reviewed draft becomes a skill agents use - with the person's edits."""
        path = self._draft_path(name)
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, ValueError):
            raise KeyError(name)
        skill = self.create_skill(data["name"], description if description is not None else data.get("description", ""),
                                  steps if steps is not None else data.get("steps", []),
                                  data.get("triggers", []), data.get("tags"))
        os.remove(path)
        return skill

    def discard(self, name: str) -> None:
        try:
            os.remove(self._draft_path(name))
        except FileNotFoundError:
            raise KeyError(name)

    def delete_skill(self, name: str) -> bool:
        """Remove a published skill (.md and memory record)."""
        safe = _sanitize_name(name)
        if not safe:
            raise KeyError(name)
        removed = False
        filepath = os.path.join(self.skills_dir, safe + ".md")
        if os.path.isfile(filepath):
            os.remove(filepath)
            removed = True
        from app.agent.memory import get_memory
        memory = get_memory()
        if hasattr(memory, "delete_skill") and memory.delete_skill(name):
            removed = True
        if not removed:
            raise KeyError(name)
        return True

    def list_skills(self) -> List[Dict[str, Any]]:
        """List the published skills (what agents are shown)."""
        skills = []

        # From files
        if os.path.isdir(self.skills_dir):
            for filename in sorted(os.listdir(self.skills_dir)):
                if not filename.endswith(".md"):
                    continue
                filepath = os.path.join(self.skills_dir, filename)
                try:
                    text = Path(filepath).read_text(encoding="utf-8")
                    name, desc = self._parse_skill_header(text)
                    skills.append({
                        "name": name or filename[:-3],
                        "description": desc or "",
                        "file": filepath,
                        "source": "auto",
                        "status": "published",
                    })
                except OSError:
                    continue

        # Deduplicate with memory DB skills
        from app.agent.memory import get_memory
        memory = get_memory()
        db_skills = memory.get_skills()
        seen_names = {s["name"] for s in skills}
        for skill in db_skills:
            if skill["name"] not in seen_names:
                skill["source"] = "memory"
                skill["status"] = "published"
                skills.append(skill)

        return skills

    def find_applicable_skills(self, user_message: str) -> List[Dict]:
        """Find skills that might apply to the user's current request."""
        from app.agent.memory import get_memory
        memory = get_memory()
        return memory.find_matching_skills(user_message)

    def get_skills_prompt_context(self, user_message: str = "") -> str:
        """Generate prompt context about available and matching skills."""
        all_skills = self.list_skills()
        if not all_skills:
            return ""

        lines = ["\n\nLEARNED SKILLS:"]
        matching = self.find_applicable_skills(user_message) if user_message else []

        if matching:
            lines.append("Skills relevant to this request:")
            for skill in matching[:3]:
                steps_text = " → ".join(skill.get("steps", [])[:5])
                lines.append(f"  • {skill['name']}: {steps_text}")

        lines.append(f"\nAll available skills ({len(all_skills)} total):")
        for skill in all_skills[:10]:
            lines.append(f"  - {skill['name']}: {skill.get('description', '')[:100]}")

        return "\n".join(lines)

    @staticmethod
    def _parse_skill_header(text: str):
        """Extract name and description from YAML frontmatter."""
        name = description = ""
        front = re.match(r"^---\s*\n(.*?)\n---", text, re.DOTALL)
        if front:
            for line in front.group(1).splitlines():
                key, _, value = line.partition(":")
                key = key.strip()
                value = value.strip().strip("\"'")
                if key == "name":
                    name = value
                elif key == "description":
                    description = value
        return name, description

    @staticmethod
    def extract_skill_from_session(task: str, steps_taken: int,
                                   tools_used: List[str],
                                   summary: str,
                                   tool_trace: Optional[List[Dict[str, Any]]] = None) -> Optional[Dict]:
        """Analyze a completed session and suggest a skill extraction.

        Returns a skill definition dict if the session was complex enough
        to warrant skill creation, None otherwise.
        """
        if steps_taken < 3 or len(set(tools_used)) < 2:
            return None

        # Infer triggers from the task description
        triggers = []
        task_lower = task.lower()
        trigger_patterns = [
            (r"deploy", "deploy"),
            (r"test", "run tests"),
            (r"fix\s+(?:bug|error|issue)", "fix bug"),
            (r"refactor", "refactor"),
            (r"create\s+(?:new|a)", "create"),
            (r"install|setup|configure", "setup"),
            (r"debug", "debug"),
            (r"build", "build"),
            (r"migrate", "migrate"),
            (r"update|upgrade", "update"),
        ]
        for pattern, trigger in trigger_patterns:
            if re.search(pattern, task_lower):
                triggers.append(trigger)

        if not triggers:
            triggers = [task_lower.split()[0] if task_lower.split() else "general"]

        steps: List[str] = []
        if tool_trace:
            verb_map = {
                "read_file": "Read",
                "edit_file": "Edit",
                "write_file": "Write",
                "multi_edit": "Multi-edit",
                "run_command": "Run verification",
                "verify_app": "Verify app",
                "diagnostics": "Check diagnostics",
                "web_search": "Search web",
                "git": "Git",
            }
            for item in tool_trace:
                if not isinstance(item, dict) or not item.get("ok", True):
                    continue
                tname = str(item.get("tool") or "").strip()
                target = str(item.get("target") or "").strip()
                if not tname:
                    continue
                try:
                    from app.guardian import mask_text
                    target, _ = mask_text(target, contacts=False)
                except Exception:
                    pass
                prefix = verb_map.get(tname, f"Use {tname}")
                step_line = f"{prefix}: {target[:120]}" if target else prefix
                if step_line not in steps:
                    steps.append(step_line)
                    if len(steps) >= 12:
                        break
        if not steps:
            steps = [f"Used {tool}" for tool in dict.fromkeys(tools_used)]

        return {
            "name": f"auto_{_sanitize_name(task[:40])}",
            "description": summary[:200] if summary else task[:200],
            "steps": steps,
            "triggers": triggers,
            "tags": ["auto-generated"],
        }


# Global instance
_creator: Optional[SkillCreator] = None


def get_skill_creator() -> SkillCreator:
    global _creator
    if _creator is None:
        _creator = SkillCreator()
    return _creator
