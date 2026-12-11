"""Server-side episode -> media file mapping.

This mapping exists only in Python. No episode media path is stored in SQLite,
so the search endpoint's SQL injection (the single injection point in the app)
cannot be used to read a path that leads to the flag media. The only way to
obtain the bytes is the authenticated, plan-gated route `/api/episodes/<id>`.
"""

from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ASSETS_DIR = (BASE_DIR / "assets").resolve()

# Episode display number -> media file, relative to assets/.
# Episode 8 carries the challenge flag inside the video frames.
EPISODE_MEDIA = {
    8: "flag/episode8.mp4",
}


def media_file(number):
    """Absolute path of an episode's media file, or None when it is absent."""
    rel = EPISODE_MEDIA.get(int(number))
    if not rel:
        return None
    path = (ASSETS_DIR / rel).resolve()
    if path.parent != ASSETS_DIR and ASSETS_DIR not in path.parents:
        return None
    return path if path.is_file() else None


def has_media(number):
    return media_file(number) is not None


def episode_art(number):
    """Public thumbnail URL for an episode, or None when the art is missing."""
    name = f"episodes/ep-{int(number):02d}.jpg"
    if (ASSETS_DIR / name).is_file():
        return f"/assets/{name}"
    return None
