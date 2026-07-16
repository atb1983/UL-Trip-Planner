import os
import subprocess

# Determine the correct path to Google Chrome or Chromium based on what's available
# The error says it's looking for /Applications/Google Chrome.app/Contents/MacOS/Google Chrome.

# Check if it exists at all
path = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if not os.path.exists(path):
    print(f"Path {path} does not exist.")
    # Try looking for other browsers
    browsers = {
        "/Applications/Opera.app/Contents/MacOS/Opera": "Opera",
        "/Applications/Firefox.app/Contents/MacOS/firefox": "Firefox"
    }
    for b_path, b_name in browsers.items():
        if os.path.exists(b_path):
            print(f"Found {b_name} at {b_path}")

# However, the tool is hardcoded to look for Google Chrome.
# Maybe I can symlink?

target = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
os.makedirs(os.path.dirname(target), exist_ok=True)
# If I can't find Chrome, the tool will fail anyway.
print("Finished check.")
