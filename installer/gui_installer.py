#!/usr/bin/env python3
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import threading
import tkinter as tk
from tkinter import ttk, messagebox
from installer.lib.installer_core import *

class VeloCY_V4_5Installer(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title('VeloCY V4.5 Installer')
        self.geometry('980x720')
        self.configure(bg='#f4f7fb')
        self.log_file = log_path()
        self.password_var = tk.StringVar()
        self._build()

    def write_log(self, msg):
        with self.log_file.open('a', encoding='utf-8') as fh:
            fh.write(str(msg) + '\n')
        self.console.insert('end', str(msg) + '\n')
        self.console.see('end')
        self.status_var.set(str(msg)[:120])
        self.update_idletasks()

    def _run(self, label, func):
        def task():
            try:
                self.write_log(f'=== {label} ===')
                result = func(self.write_log)
                self.write_log(f'OK: {label}')
                if result not in (None, True, False, '', []):
                    self.write_log(result)
            except Exception as exc:
                self.write_log(f'ERROR: {exc}')
                messagebox.showerror('VeloCY V4.5 Installer', str(exc))
        threading.Thread(target=task, daemon=True).start()

    def _build(self):
        outer = ttk.Frame(self, padding=18)
        outer.pack(fill='both', expand=True)
        title = ttk.Label(outer, text='VeloCY V4.5 Production Installer', font=('Arial', 20, 'bold'))
        title.pack(anchor='w')
        ttk.Label(outer, text='GUI installer, dependency manager, port cleaner, launcher.').pack(anchor='w', pady=(4,12))

        pwd_row = ttk.Frame(outer)
        pwd_row.pack(fill='x', pady=(0,12))
        ttk.Label(pwd_row, text='Sudo password (stored nowhere; GUI currently uses it only for future elevated flows):').pack(side='left')
        ttk.Entry(pwd_row, textvariable=self.password_var, show='*', width=26).pack(side='left', padx=10)

        btn_grid = ttk.Frame(outer)
        btn_grid.pack(fill='x')
        actions = [
            ('1. Check System', check_system),
            ('2. Install All Dependencies', install_all_dependencies),
            ('3. Install App', install_app),
            ('4. Remove Previous Installation', remove_previous_installation),
            ('5. Open Logs', open_logs),
            ('6. Free Required Ports', free_required_ports),
            ('7. Benchmark Hardware', benchmark_hardware),
            ('8. Launch App', launch_app),
            ('9. Create Desktop Shortcut', create_desktop_shortcut),
            ('10. Open Installation Folder', open_installation_folder),
        ]
        for i,(label,fn) in enumerate(actions):
            b = ttk.Button(btn_grid, text=label, command=lambda l=label,f=fn: self._run(l, f))
            b.grid(row=i//2, column=i%2, padx=8, pady=8, sticky='ew')
        btn_grid.columnconfigure(0, weight=1)
        btn_grid.columnconfigure(1, weight=1)

        self.status_var = tk.StringVar(value='Ready')
        ttk.Label(outer, textvariable=self.status_var).pack(anchor='w', pady=(10,6))
        self.progress = ttk.Progressbar(outer, mode='indeterminate')
        self.progress.pack(fill='x', pady=(0,10))
        self.progress.start(12)

        self.console = tk.Text(outer, height=24, wrap='word')
        self.console.pack(fill='both', expand=True)

if __name__ == '__main__':
    VeloCY_V4_5Installer().mainloop()
