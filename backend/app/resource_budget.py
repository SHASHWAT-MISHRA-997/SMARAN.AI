"""Bound local inference before it consumes Windows' remaining working memory."""
import time
import psutil

GIB=1024**3
def available_memory():
    return psutil.virtual_memory().available

class MemoryPressure(RuntimeError):
    pass

class MemoryBudget:
    def __init__(self,minimum_start_gib=8):
        self.minimum_start_gib=max(6,float(minimum_start_gib))
        self.last_check=0
        self.pressure_since=None

    def before_start(self):
        try: available=available_memory()
        except Exception:
            raise MemoryPressure('Local generation cannot check available memory. No cloud request was made.') from None
        if available<self.minimum_start_gib*GIB:
            raise MemoryPressure(f'Local generation needs at least {self.minimum_start_gib:g} GB of free system memory. Close memory-heavy apps and retry; no cloud request was made.')

    def check(self):
        now=time.monotonic()
        if now-self.last_check<.5:return
        self.last_check=now
        try: available=available_memory()
        except Exception:
            raise MemoryPressure('Local generation stopped because memory monitoring became unavailable. No cloud request was made.') from None
        if available<.5*GIB:
            raise MemoryPressure('Local generation stopped to keep this PC responsive: available memory is too low. No cloud request was made.')
        if available<1.5*GIB:
            if self.pressure_since is None:self.pressure_since=now
            elif now-self.pressure_since>=2:
                raise MemoryPressure('Local generation stopped to keep this PC responsive: memory stayed low. No cloud request was made.')
        else:self.pressure_since=None
