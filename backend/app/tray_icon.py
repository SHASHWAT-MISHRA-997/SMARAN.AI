"""A notification-area (tray) icon for SMARAN on Windows, with Open and Quit.

Closing SMARAN's window used to quit it, and Dots, the Telegram bot and
scheduled jobs stopped with it. With "Keep running when the window is
closed" on (Settings > General (Desktop)), closing hides the window and this
icon stays, so the work goes on and there is a plain way back in or out.

Pure Win32 through ctypes - no tray library is bundled, and adding one to
the frozen build is a risk this does not need.
"""
from __future__ import annotations

import ctypes
import logging
import sys
import threading
from ctypes import wintypes
from typing import Callable, Optional

logger = logging.getLogger(__name__)

WM_APP_TRAY = 0x8000 + 1
WM_DESTROY, WM_CLOSE, WM_COMMAND = 0x0002, 0x0010, 0x0111
WM_LBUTTONUP, WM_LBUTTONDBLCLK, WM_RBUTTONUP = 0x0202, 0x0203, 0x0205
NIM_ADD, NIM_MODIFY, NIM_DELETE = 0, 1, 2
NIF_MESSAGE, NIF_ICON, NIF_TIP, NIF_INFO = 0x1, 0x2, 0x4, 0x10
MF_STRING, MF_SEPARATOR = 0x0, 0x800
TPM_RETURNCMD, TPM_RIGHTBUTTON = 0x0100, 0x0002
CMD_OPEN, CMD_QUIT = 1, 2
CMD_EXTRA = 100          # extra menu items are CMD_EXTRA + their index
MF_GRAYED = 0x1

if sys.platform == "win32":
    LRESULT = ctypes.c_ssize_t
    WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)

    class WNDCLASSW(ctypes.Structure):
        _fields_ = [("style", wintypes.UINT), ("lpfnWndProc", WNDPROC), ("cbClsExtra", ctypes.c_int),
                    ("cbWndExtra", ctypes.c_int), ("hInstance", wintypes.HINSTANCE), ("hIcon", wintypes.HICON),
                    ("hCursor", wintypes.HANDLE), ("hbrBackground", wintypes.HBRUSH),
                    ("lpszMenuName", wintypes.LPCWSTR), ("lpszClassName", wintypes.LPCWSTR)]

    class NOTIFYICONDATAW(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("hWnd", wintypes.HWND), ("uID", wintypes.UINT),
                    ("uFlags", wintypes.UINT), ("uCallbackMessage", wintypes.UINT), ("hIcon", wintypes.HICON),
                    ("szTip", wintypes.WCHAR * 128), ("dwState", wintypes.DWORD), ("dwStateMask", wintypes.DWORD),
                    ("szInfo", wintypes.WCHAR * 256), ("uVersion", wintypes.UINT),
                    ("szInfoTitle", wintypes.WCHAR * 64), ("dwInfoFlags", wintypes.DWORD),
                    ("guidItem", ctypes.c_byte * 16), ("hBalloonIcon", wintypes.HICON)]


class Tray:
    """One icon. Callbacks run on the tray's own thread."""

    def __init__(self, on_open: Callable[[], None], on_quit: Callable[[], None],
                 tip: str = "SMARAN.AI - running in the background",
                 extras=None) -> None:
        """`extras`: (label, callback) pairs shown between Open and Quit. A
        label may be a function, read each time the menu opens; a callback of
        None is shown greyed (a line of information)."""
        self.on_open, self.on_quit, self.tip = on_open, on_quit, tip[:127]
        self.extras = list(extras or [])
        self._hwnd: Optional[int] = None
        self._thread: Optional[threading.Thread] = None
        self._ready = threading.Event()
        self._proc = None          # kept alive: Windows calls it for the life of the window
        self.shown = False

    # -- public -------------------------------------------------------------

    def show(self, notice: str = "") -> bool:
        """Put the icon in the notification area (once); optionally a notice."""
        if sys.platform != "win32":
            return False
        if self._thread is None:
            self._thread = threading.Thread(target=self._run, name="smaran-tray", daemon=True)
            self._thread.start()
            self._ready.wait(5)
        if not self._hwnd:
            return False
        if notice:
            self._notify(NIM_MODIFY, notice)
        return self.shown

    def remove(self) -> None:
        if self._hwnd:
            ctypes.windll.user32.PostMessageW(self._hwnd, WM_CLOSE, 0, 0)

    # -- internals ----------------------------------------------------------

    def _data(self) -> "NOTIFYICONDATAW":
        nid = NOTIFYICONDATAW()
        nid.cbSize = ctypes.sizeof(NOTIFYICONDATAW)
        nid.hWnd = self._hwnd
        nid.uID = 1
        return nid

    def _notify(self, action: int, info: str = "") -> bool:
        nid = self._data()
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP
        nid.uCallbackMessage = WM_APP_TRAY
        nid.hIcon = self._icon
        nid.szTip = self.tip
        if info:
            nid.uFlags |= NIF_INFO
            nid.szInfo = info[:255]
            nid.szInfoTitle = "SMARAN.AI"
        return bool(ctypes.windll.shell32.Shell_NotifyIconW(action, ctypes.byref(nid)))

    def _menu(self) -> int:
        user32 = ctypes.windll.user32
        menu = user32.CreatePopupMenu()
        user32.AppendMenuW(menu, MF_STRING, CMD_OPEN, "Open SMARAN")
        if self.extras:
            user32.AppendMenuW(menu, MF_SEPARATOR, 0, None)
        for index, (label, callback) in enumerate(self.extras):
            try:
                text = str(label() if callable(label) else label)
            except Exception:  # noqa: BLE001
                text = "?"
            user32.AppendMenuW(menu, MF_STRING | (0 if callback else MF_GRAYED), CMD_EXTRA + index, text[:120])
        user32.AppendMenuW(menu, MF_SEPARATOR, 0, None)
        user32.AppendMenuW(menu, MF_STRING, CMD_QUIT, "Quit SMARAN")
        point = wintypes.POINT()
        user32.GetCursorPos(ctypes.byref(point))
        user32.SetForegroundWindow(self._hwnd)          # so the menu closes when clicked away from
        chosen = user32.TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, point.x, point.y, 0, self._hwnd, None)
        user32.DestroyMenu(menu)
        return chosen

    def _call(self, fn: Callable[[], None]) -> None:
        try:
            fn()
        except Exception:  # noqa: BLE001 - a callback must not take the tray down
            logger.warning("tray action failed", exc_info=True)

    def _run(self) -> None:
        user32, shell32, kernel32 = ctypes.windll.user32, ctypes.windll.shell32, ctypes.windll.kernel32
        user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.DefWindowProcW.restype = LRESULT

        def proc(hwnd, msg, wparam, lparam):
            if msg == WM_APP_TRAY:
                event = lparam & 0xFFFF
                if event in (WM_LBUTTONUP, WM_LBUTTONDBLCLK):
                    self._call(self.on_open)
                elif event == WM_RBUTTONUP:
                    chosen = self._menu()
                    if chosen == CMD_OPEN:
                        self._call(self.on_open)
                    elif chosen == CMD_QUIT:
                        self._call(self.on_quit)
                    elif CMD_EXTRA <= chosen < CMD_EXTRA + len(self.extras):
                        callback = self.extras[chosen - CMD_EXTRA][1]
                        if callback:
                            # Off the tray's thread: a callback may take a while.
                            threading.Thread(target=self._call, args=(callback,), daemon=True).start()
                return 0
            if msg == WM_CLOSE:
                self._notify(NIM_DELETE)
                self.shown = False
                user32.DestroyWindow(hwnd)
                return 0
            if msg == WM_DESTROY:
                user32.PostQuitMessage(0)
                return 0
            return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

        self._proc = WNDPROC(proc)
        instance = kernel32.GetModuleHandleW(None)
        wc = WNDCLASSW()
        wc.lpfnWndProc = self._proc
        wc.hInstance = instance
        wc.lpszClassName = "SmaranTrayWindow"
        user32.RegisterClassW(ctypes.byref(wc))
        user32.CreateWindowExW.restype = wintypes.HWND
        self._hwnd = user32.CreateWindowExW(0, "SmaranTrayWindow", "SMARAN tray", 0, 0, 0, 0, 0,
                                            None, None, instance, None)
        icon = shell32.ExtractIconW(instance, sys.executable, 0)
        self._icon = icon if icon and icon > 1 else user32.LoadIconW(None, ctypes.c_void_p(32512))  # IDI_APPLICATION
        self.shown = self._notify(NIM_ADD)
        self._ready.set()
        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))
        self._hwnd = None
