"""Apply process limits before reading any untrusted input. Fail closed."""

import os
import sys

MEMORY = 384 * 1024 * 1024


def windows_limits():
    import ctypes as c
    from ctypes import wintypes as w

    class Basic(c.Structure):
        _fields_ = [
            ("process_time", c.c_int64),
            ("job_time", c.c_int64),
            ("flags", w.DWORD),
            ("minimum", c.c_size_t),
            ("maximum", c.c_size_t),
            ("processes", w.DWORD),
            ("affinity", c.c_size_t),
            ("priority", w.DWORD),
            ("scheduling", w.DWORD),
        ]

    class Extended(c.Structure):
        _fields_ = [
            ("basic", Basic),
            ("io", c.c_uint64 * 6),
            ("memory", c.c_size_t),
            ("job_memory", c.c_size_t),
            ("peak", c.c_size_t),
            ("job_peak", c.c_size_t),
        ]

    kernel = c.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = w.HANDLE
    kernel.SetInformationJobObject.argtypes = [w.HANDLE, c.c_int, c.c_void_p, w.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    kernel.GetCurrentProcess.restype = w.HANDLE
    job = kernel.CreateJobObjectW(None, None)
    limits = Extended()
    limits.basic.flags = 0x100 | 0x8  # process memory and active process count
    limits.basic.processes = 1
    limits.memory = MEMORY
    if not job or not kernel.SetInformationJobObject(job, 9, c.byref(limits), c.sizeof(limits)):
        raise c.WinError(c.get_last_error())
    if not kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess()):
        raise c.WinError(c.get_last_error())
    # This process retains the job handle until exit.


def restrict(event, args):
    if event.startswith(
        ("socket.", "subprocess.", "ctypes.", "os.", "shutil.", "winreg.")
    ) or event in {
        "open",
        "exec",
        "compile",
        "import",
        "builtins.input",
        "sys.settrace",
        "sys.setprofile",
    }:
        raise PermissionError("Parser operation denied")


def isolate():
    if os.name == "nt":
        windows_limits()
    else:
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (MEMORY, MEMORY))
        resource.setrlimit(resource.RLIMIT_CPU, (20, 21))
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    sys.addaudithook(restrict)
