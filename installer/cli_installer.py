#!/usr/bin/env python3
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from installer.lib.installer_core import *

LOG_FILE = log_path()

def logger(msg):
    print(msg)
    with LOG_FILE.open('a', encoding='utf-8') as fh:
        fh.write(str(msg) + '\n')

COMMANDS = {
    'check-system': check_system,
    'install-all-dependencies': install_all_dependencies,
    'install-app': install_app,
    'remove-previous-installation': remove_previous_installation,
    'open-logs': open_logs,
    'free-required-ports': free_required_ports,
    'benchmark-hardware': benchmark_hardware,
    'launch-app': launch_app,
    'create-desktop-shortcut': create_desktop_shortcut,
    'open-installation-folder': open_installation_folder,
}

if __name__ == '__main__':
    import sys
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'check-system'
    if cmd not in COMMANDS:
        raise SystemExit(f'Unknown command: {cmd}')
    COMMANDS[cmd](logger)
