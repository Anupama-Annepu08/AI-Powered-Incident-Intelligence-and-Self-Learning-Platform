import sys

from app.memory import HindsightError, HindsightMemory


def main() -> int:
    try:
        HindsightMemory().check_connection()
    except HindsightError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print("Configured existing Hindsight bank is reachable.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
