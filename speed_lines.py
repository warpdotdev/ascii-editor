#!/usr/bin/env python3
"""Single-character ASCII animation: horizontal lines of speed streaming past.

Each "speed line" is a short streak of a single character ('-') that flies
from right to left at its own velocity, leaving the impression of motion blur.
Run it and watch; press Ctrl-C to stop.

    python3 speed_lines.py
"""

import os
import random
import shutil
import sys
import time

CHAR = "-"          # the single character everything is drawn with
FPS = 30
DENSITY = 0.5       # fraction of rows that carry a streak at any time


def term_size():
    size = shutil.get_terminal_size(fallback=(80, 24))
    return size.columns, size.lines


class Streak:
    """A single horizontal streak flying leftward."""

    def __init__(self, width):
        self.reset(width, initial=True)

    def reset(self, width, initial=False):
        self.length = random.randint(3, max(4, width // 4))
        self.speed = random.uniform(0.4, 1.6) * (width / 60)
        # start off the right edge; head position is a float for sub-cell motion
        self.x = random.uniform(0, width) if initial else width + self.length

    def step(self, width):
        self.x -= self.speed
        if self.x + self.length < 0:        # fully off the left edge
            self.reset(width)


def main():
    width, height = term_size()

    # pick which rows are "active" speed lanes
    rows = list(range(height - 1))
    random.shuffle(rows)
    active = sorted(rows[: max(1, int(len(rows) * DENSITY))])
    streaks = {r: Streak(width) for r in active}

    sys.stdout.write("\033[?25l")           # hide cursor
    try:
        while True:
            w, h = term_size()
            if (w, h) != (width, height):    # terminal resized -> rebuild
                width, height = w, h
                rows = list(range(height - 1))
                random.shuffle(rows)
                active = sorted(rows[: max(1, int(len(rows) * DENSITY))])
                streaks = {r: Streak(width) for r in active}

            # build a blank frame, then paint each streak into its row
            grid = [[" "] * width for _ in range(height - 1)]
            for r, s in streaks.items():
                s.step(width)
                head = int(s.x)
                for i in range(s.length):
                    col = head + i
                    if 0 <= col < width:
                        grid[r][col] = CHAR

            frame = "\n".join("".join(row) for row in grid)
            sys.stdout.write("\033[H" + frame)   # cursor home, then draw
            sys.stdout.flush()
            time.sleep(1 / FPS)
    except KeyboardInterrupt:
        pass
    finally:
        sys.stdout.write("\033[?25h\033[2J\033[H")   # show cursor, clear
        sys.stdout.flush()


if __name__ == "__main__":
    os.system("")   # enable ANSI on some terminals
    sys.stdout.write("\033[2J")
    main()
