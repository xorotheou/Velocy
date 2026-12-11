from __future__ import annotations
import json, os, platform, shutil, socket, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"
BACKEND = ROOT / "backend"
LOG_DIR = ROOT / "installer" / "logs"
RUNTIME_DIR = ROOT / ".runtime"
DESKTOP_FILE = Path.home() / ".local/share/applications/velocy45.desktop"
LOG_DIR.mkdir(parents=True, exist_ok=True)
RUNTIME_DIR.mkdir(parents=True, exist_ok=True)

class InstallerError(RuntimeError):
    pass

def log_path():
    return LOG_DIR / f"installer_{time.strftime('%Y%m%d_%H%M%S')}.log"

def run(cmd, cwd=None, env=None, log=None, check=True):
    if log:
        log(f"$ {' '.join(cmd)}")
    result = subprocess.run(cmd, cwd=cwd, env=env, text=True, capture_output=True)
    if result.stdout and log:
        log(result.stdout.rstrip())
    if result.stderr and log:
        log(result.stderr.rstrip())
    if check and result.returncode != 0:
        raise InstallerError(f"Command failed ({result.returncode}): {' '.join(cmd)}")
    return result

def command_exists(name):
    return shutil.which(name) is not None



def ensure_ports(log=None):
    script = ROOT / "installer" / "bin" / "velocy45_ports.sh"
    result = subprocess.run(["bash", str(script)], cwd=str(ROOT), text=True, capture_output=True)
    if log:
        if result.stdout.strip():
            log(result.stdout.strip())
        if result.stderr.strip():
            log(result.stderr.strip())
    if result.returncode != 0:
        raise InstallerError("Could not allocate VeloCY V4.5 permanent ports")
    config = RUNTIME_DIR / "velocy45_ports.env"
    values = {}
    for line in config.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    backend = int(values.get("VELOCY45_BACKEND_PORT", "9443"))
    frontend = int(values.get("VELOCY45_FRONTEND_PORT", "9444"))
    os.environ["VELOCY45_BACKEND_PORT"] = str(backend)
    os.environ["VELOCY45_FRONTEND_PORT"] = str(frontend)
    return backend, frontend, str(config)

def is_port_open(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.3)
        return sock.connect_ex(('127.0.0.1', port)) == 0

def check_system(log):
    info = {
        'platform': platform.platform(),
        'python': sys.version.split()[0],
        'node': shutil.which('node') or '',
        'npm': shutil.which('npm') or '',
        'git': shutil.which('git') or '',
    }
    backend_port, frontend_port, port_config = ensure_ports(log)
    ports = {p: is_port_open(p) for p in (backend_port, frontend_port)}
    log('System check complete')
    log(json.dumps({'info': info, 'ports_in_use': ports, 'velocy45_ports': {'backend': backend_port, 'frontend': frontend_port, 'config': port_config}}, indent=2))
    return {'info': info, 'ports_in_use': ports, 'velocy45_ports': {'backend': backend_port, 'frontend': frontend_port, 'config': port_config}}

def ensure_python_venv(log):
    venv_dir = RUNTIME_DIR / 'venv'
    python_bin = venv_dir / 'bin' / 'python'
    if not python_bin.exists():
        run([sys.executable, '-m', 'venv', str(venv_dir)], log=log)
    run([str(python_bin), '-m', 'pip', 'install', '--upgrade', 'pip', 'wheel', 'setuptools'], log=log)
    return python_bin

def install_all_dependencies(log):
    py = ensure_python_venv(log)
    run([str(py), '-m', 'pip', 'install', '-r', str(BACKEND / 'requirements.txt')], log=log)
    if command_exists('npm'):
        lock = FRONTEND / 'package-lock.json'
        if lock.exists():
            run(['npm', 'ci'], cwd=str(FRONTEND), log=log)
        else:
            run(['npm', 'install'], cwd=str(FRONTEND), log=log)
    else:
        raise InstallerError('npm not found on system.')
    return True

def install_app(log):
    backend_port, frontend_port, port_config = ensure_ports(log)
    log(f'Using VeloCY V4.5 permanent ports: backend={backend_port}, frontend={frontend_port}, config={port_config}')
    install_all_dependencies(log)
    py = RUNTIME_DIR / 'venv' / 'bin' / 'python'
    run([str(py), '-c', 'import sqlite3;print(sqlite3.sqlite_version)'], log=log)
    run([str(py), 'smoke_test.py'], cwd=str(ROOT), env={**os.environ, 'VELOCY45_SMOKE_PORT': str(backend_port)}, log=log)
    run(['npm', 'run', 'build'], cwd=str(FRONTEND), log=log)
    log('VeloCY V4.5 install complete')
    return True

def remove_previous_installation(log):
    for path in [RUNTIME_DIR, FRONTEND / 'node_modules', FRONTEND / 'dist']:
        if path.exists():
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink()
            log(f'Removed {path}')
    return True

def open_logs(log):
    logs = sorted(LOG_DIR.glob('installer_*.log'))
    latest = logs[-1] if logs else None
    if latest:
        log(f'Latest log: {latest}')
        return str(latest)
    log('No logs found yet.')
    return ''

def free_required_ports(log, ports=None):
    # Kept for GUI compatibility, but v.3 should not kill another app's listener.
    # It allocates a permanent free pair instead.
    backend_port, frontend_port, port_config = ensure_ports(log)
    checked = [backend_port, frontend_port] if ports is None else list(ports)
    status = {p: is_port_open(p) for p in checked}
    log(json.dumps({'velocy45_ports_checked': status, 'port_config': port_config}, indent=2))
    return [p for p, busy in status.items() if not busy]

def benchmark_hardware(log):
    import multiprocessing
    stats = {
        'cpu_count': multiprocessing.cpu_count(),
        'python': sys.version.split()[0],
        'platform': platform.platform(),
        'disk_free_gb': round(shutil.disk_usage(ROOT).free / (1024**3), 2),
    }
    meminfo = Path('/proc/meminfo')
    if meminfo.exists():
        for line in meminfo.read_text().splitlines():
            if line.startswith('MemTotal:'):
                stats['mem_total_mb'] = round(int(line.split()[1]) / 1024, 1)
                break
    log('Hardware benchmark complete')
    log(json.dumps(stats, indent=2))
    return stats

def launch_app(log):
    manage = ROOT / 'installer' / 'bin' / 'manage.sh'
    run(['bash', str(manage), 'start'], cwd=str(ROOT), log=log)
    return True

def create_desktop_shortcut(log):
    DESKTOP_FILE.parent.mkdir(parents=True, exist_ok=True)
    content = f"[Desktop Entry]\nType=Application\nName=VeloCY V4.5\nExec=bash -lc \"cd {ROOT} && ./installer/bin/manage.sh start\"\nIcon=utilities-terminal\nTerminal=true\nCategories=Utility;Development;\n"
    DESKTOP_FILE.write_text(content)
    os.chmod(DESKTOP_FILE, 0o755)
    log(f'Created desktop shortcut at {DESKTOP_FILE}')
    return str(DESKTOP_FILE)

def open_installation_folder(log):
    log(f'Installation folder: {ROOT}')
    return str(ROOT)
