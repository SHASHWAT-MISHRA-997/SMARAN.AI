"""The window in front, as Windows describes it: its buttons, menu items,
tabs, links and fields, by name - and pressing one by name.

The screen loop chose a pixel on a screenshot and clicked it. That is slow
to get right and it misses: on the owner's PC it ended on Network & internet
when asked for the Windows version. Windows already knows every control in a
window (UI Automation, the accessibility layer screen readers use), with its
name and exact place. Given that list, the model picks "[12] About" instead
of a coordinate, and the control is operated through UI Automation itself -
Invoke, Select, Toggle, Expand, or setting a field's value - so there is no
coordinate to get wrong. Only a control that supports none of those is
clicked, at its exact centre.

Before acting, the control is found again and its name compared with the
one the model chose, so a window that changed in between is not pressed
blindly.

One PowerShell process serves every request, one JSON line in and one out.
Started per request it cost 1.3 s to read a window and 1.8 s to press -
more than half of every step - nearly all of it starting PowerShell and
compiling the helper type. If it stops answering it is replaced.
"""
from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import threading
from typing import Any, Dict, Optional

MAX_ELEMENTS = 90

# Requests arrive as JSON lines on stdin: {"mode", "index", "expect", "text",
# "skip"}; each gets one JSON line back. The control list is walked in the
# same order every time, so an index from "list" names the same control in
# "press" - and the name is checked as well, in case the window changed.
_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);
  public static string Title(IntPtr h) { var s = new System.Text.StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  // Windows refuses SetForegroundWindow from a process in the background
  // (focus-stealing protection) - the window stayed behind and the model was
  // shown a browser while the list said Settings. A key event first is the
  // documented way to be allowed: Alt down and up, which does nothing else.
  public static bool Front(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, 2, IntPtr.Zero);
    bool ok = SetForegroundWindow(h);
    return ok && GetForegroundWindow() == h;
  }
}
'@
$A = [System.Windows.Automation.AutomationElement]
$CT = [System.Windows.Automation.ControlType]
$wanted = @($CT::Button, $CT::MenuItem, $CT::ListItem, $CT::TabItem, $CT::Hyperlink, $CT::Edit,
            $CT::ComboBox, $CT::CheckBox, $CT::RadioButton, $CT::TreeItem, $CT::SplitButton, $CT::Document)
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker

function Reply($obj) { return ($obj | ConvertTo-Json -Compress -Depth 4) }

function Handle($req) {
  $Mode = if ($req.mode) { [string]$req.mode } else { 'list' }
  $Index = if ($req.index -ne $null -and "$($req.index)" -ne '') { [int]$req.index } else { -1 }
  $Expect = [string]$req.expect
  $Text = [string]$req.text
  # The window being worked on: the one in front - unless that is SMARAN's
  # own window (where Start was just pressed), in which case the next one
  # down. The list used to be SMARAN's own buttons, and "Dismiss" was pressed.
  $skip = @(([string]$req.skip).Split(',') | Where-Object { $_ })
  $h = [Fg]::GetForegroundWindow()
  $guard = 0
  while ($h -ne [IntPtr]::Zero -and $guard -lt 400) {
    $t = [Fg]::Title($h)
    $own = $false
    foreach ($s in $skip) { if ($t -eq $s -or $t.StartsWith($s + ' ')) { $own = $true } }
    if (-not $own -and [Fg]::IsWindowVisible($h) -and -not [Fg]::IsIconic($h) -and $t) { break }
    $h = [Fg]::GetWindow($h, 2); $guard++   # GW_HWNDNEXT: the next window down
  }
  if ($h -eq [IntPtr]::Zero) { $h = [Fg]::GetForegroundWindow() }
  # Listing brings that window to the front, so the screenshot taken next
  # shows the same window as the list. With SMARAN's window in front and the
  # list from Settings behind it, the model believed neither and pressed the
  # Start key ten times.
  if ($Mode -eq 'list' -and $h -ne [Fg]::GetForegroundWindow()) {
    [Fg]::Front($h) | Out-Null
    Start-Sleep -Milliseconds 250
  }
  $win = $A::FromHandle($h)
  $title = $win.Current.Name
  $found = New-Object System.Collections.ArrayList
  # Depth first, children in order - the same order every time.
  function Walk($el, $depth) {
    if ($found.Count -ge __MAX__ -or $depth -gt 25) { return }
    $child = $walker.GetFirstChild($el)
    while ($child -ne $null -and $found.Count -lt __MAX__) {
      try {
        $c = $child.Current
        $r = $c.BoundingRectangle
        # Settings has controls placed nowhere (an empty or NaN rectangle):
        # not visible, and turning NaN into a coordinate stopped the list.
        $placed = (-not $r.IsEmpty) -and (-not [double]::IsNaN($r.X)) -and (-not [double]::IsInfinity($r.X)) -and $r.Width -gt 0 -and $r.Height -gt 0
        if ($placed -and -not $c.IsOffscreen -and $c.IsEnabled -and ($wanted -contains $c.ControlType) -and
            ($c.Name -or $c.ControlType -eq $CT::Edit -or $c.ControlType -eq $CT::Document)) {
          [void]$found.Add($child)
        }
      } catch {}
      Walk $child ($depth + 1)
      $child = $walker.GetNextSibling($child)
    }
  }
  Walk $win 0
  if ($Mode -eq 'list') {
    $out = @()
    for ($i = 0; $i -lt $found.Count; $i++) {
      $c = $found[$i].Current; $r = $c.BoundingRectangle
      $out += [pscustomobject]@{ i = $i; name = $c.Name; type = $c.ControlType.ProgrammaticName.Replace('ControlType.', '');
        x = [int]($r.X + $r.Width / 2); y = [int]($r.Y + $r.Height / 2) }
    }
    return (Reply ([pscustomobject]@{ window = $title; elements = $out }))
  }
  $el = $null
  if ($Index -ge 0 -and $Index -lt $found.Count -and (-not $Expect -or $found[$Index].Current.Name -eq $Expect)) {
    $el = $found[$Index]
  } elseif ($Expect) {
    # A page that is still loading renumbers its controls between the list
    # and the press: on YouTube "[15] Search" became "YouTube Home" three
    # times in one run. The control with the same name is pressed instead -
    # the nearest to where it was when there are several. Never another name.
    $same = @($found | Where-Object { $_.Current.Name -eq $Expect })
    if ($same.Count -eq 1) { $el = $same[0] }
    elseif ($same.Count -gt 1 -and $req.x -ne $null -and $req.y -ne $null) {
      $best = $null; $bestD = [double]::MaxValue
      foreach ($s in $same) {
        $r = $s.Current.BoundingRectangle
        $d = [math]::Pow(($r.X + $r.Width / 2) - [double]$req.x, 2) + [math]::Pow(($r.Y + $r.Height / 2) - [double]$req.y, 2)
        if ($d -lt $bestD) { $bestD = $d; $best = $s }
      }
      $el = $best
    }
  }
  if ($el -eq $null) {
    $now = if ($Index -ge 0 -and $Index -lt $found.Count) { "'$($found[$Index].Current.Name)'" } else { 'nothing' }
    return (Reply @{ ok = $false; error = "The window changed: [$Index] is now $now, and no control called '$Expect' is there. Nothing was pressed." })
  }
  $c = $el.Current
  # Brought to the front first: pressed behind SMARAN's window it still works,
  # but the next screenshot - and the check of the result - would show SMARAN.
  [Fg]::Front($h) | Out-Null
  Start-Sleep -Milliseconds 120
  $o = $null
  try {
    if ($Mode -eq 'set_text') {
      if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$o) -and -not $o.Current.IsReadOnly) {
        $o.SetValue($Text); $how = 'set its text'
      } else {
        return (Reply @{ ok = $false; error = "'$($c.Name)' does not take text that way - click it and type instead." })
      }
    } elseif ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$o)) { $o.Invoke(); $how = 'pressed' }
    elseif ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$o)) { $o.Select(); $how = 'selected' }
    elseif ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$o)) { $o.Toggle(); $how = 'toggled' }
    elseif ($el.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$o)) {
      if ($o.Current.ExpandCollapseState -eq 'Expanded') { $o.Collapse() } else { $o.Expand() }; $how = 'expanded'
    } else {
      $r = $c.BoundingRectangle
      [Fg]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) | Out-Null
      [Fg]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero); [Fg]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero)
      $how = 'clicked its centre'
    }
    return (Reply @{ ok = $true; how = $how; name = $c.Name; type = $c.ControlType.ProgrammaticName.Replace('ControlType.', '') })
  } catch {
    return (Reply @{ ok = $false; error = "Windows would not do it: $($_.Exception.Message)" })
  }
}

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
while ($true) {
  $line = $stdin.ReadLine()
  if ($line -eq $null) { break }
  if (-not $line.Trim()) { continue }
  try { $answer = Handle ($line | ConvertFrom-Json) }
  catch { $answer = Reply @{ ok = $false; error = "Could not read the window: $($_.Exception.Message)" } }
  [Console]::Out.WriteLine($answer)
  [Console]::Out.Flush()
}
""".replace("__MAX__", str(MAX_ELEMENTS))


class _Host:
    """The PowerShell process that answers, kept between requests."""

    def __init__(self) -> None:
        self.proc: Optional[subprocess.Popen] = None
        self.lines: "queue.Queue[str]" = queue.Queue()
        self.lock = threading.Lock()

    def _start(self) -> None:
        self.proc = subprocess.Popen(
            ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
             "-Command", "& {" + _SCRIPT + "}"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self.lines = queue.Queue()
        out = self.proc.stdout

        def read(stream=out, sink=self.lines):
            for raw in iter(stream.readline, b""):
                sink.put(raw.decode("utf-8", "replace"))

        threading.Thread(target=read, daemon=True, name="ui-tree-reader").start()

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.kill()
            except OSError:
                pass
        self.proc = None

    def ask(self, request: Dict[str, Any], timeout: float) -> Optional[Dict[str, Any]]:
        with self.lock:
            for _attempt in range(2):
                if self.proc is None or self.proc.poll() is not None:
                    self._start()
                try:
                    self.proc.stdin.write((json.dumps(request) + "\n").encode("utf-8"))
                    self.proc.stdin.flush()
                    line = self.lines.get(timeout=timeout)
                    return json.loads(line.strip().lstrip("﻿"))
                except (OSError, ValueError, queue.Empty):
                    # It stopped answering or said something unreadable: a
                    # fresh one for the second try, and for whoever asks next.
                    self.stop()
            return None


_host = _Host()


def _run(inputs: Dict[str, str], timeout: float = 25) -> Optional[Dict[str, Any]]:
    if sys.platform != "win32":
        return None
    # SMARAN's own windows are never the one being worked on.
    request = {**inputs, "skip": os.environ.get("SMARAN_UIA_SKIP", "SMARAN.AI")}
    return _host.ask(request, timeout)


def elements() -> Optional[Dict[str, Any]]:
    """{"window": title, "elements": [{"i", "name", "type", "x", "y"}, ...]}
    for the window in front, or None when it cannot be read."""
    got = _run({"mode": "list"})
    if not got or "elements" not in got:
        return None
    items = got.get("elements") or []
    if isinstance(items, dict):           # one element comes back as an object
        items = [items]
    got["elements"] = items
    return got


def operate(index: int, expect_name: str, text: Optional[str] = None,
            near: Optional[tuple] = None) -> Dict[str, Any]:
    """Press (or, with text, fill) control `index` - if it is still the one
    called `expect_name`; if the window renumbered, the control with that
    name (nearest `near`, the x, y it was listed at, when there are several)."""
    inputs = {"mode": "set_text" if text is not None else "press", "index": int(index),
              "expect": expect_name or ""}
    if near:
        inputs["x"], inputs["y"] = int(near[0]), int(near[1])
    if text is not None:
        inputs["text"] = text
    got = _run(inputs)
    if not got:
        return {"success": False, "error": "Windows did not answer the request."}
    if got.get("ok"):
        what = f'{got.get("how", "pressed")} "{got.get("name") or expect_name}"'
        return {"success": True, "message": what[0].upper() + what[1:] + "."}
    return {"success": False, "error": got.get("error") or "It could not be done."}


def listing(tree: Optional[Dict[str, Any]], limit: int = MAX_ELEMENTS) -> str:
    """The list as the model reads it: [index] Type "Name"."""
    if not tree or not tree.get("elements"):
        return ""
    lines = [f'[{e["i"]}] {e.get("type", "")} "{(e.get("name") or "").strip()[:70]}"'
             for e in tree["elements"][:limit]]
    return "\n".join(lines)
