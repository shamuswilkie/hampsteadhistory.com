"""Set each file's modified time to the time of the last commit that changed it.

A fresh checkout gives every file the time of the checkout, so the deploy
(.github/workflows/deploy.yml) would see every file as new. With commit times,
"newer than the server's copy" means "changed since it was last uploaded".
"""
import os
import subprocess

seen = set()
when = None
log = subprocess.run(["git", "log", "--format=@%ct", "--name-only", "--no-renames"],
                     capture_output=True, text=True, check=True).stdout
for line in log.splitlines():
    if line.startswith("@"):
        when = int(line[1:])
    elif line and line not in seen:
        seen.add(line)   # Newest commit first, so the first time a file shows is its latest change
        if os.path.isfile(line):
            os.utime(line, (when, when))
print(f"Set times on {len(seen)} files")
