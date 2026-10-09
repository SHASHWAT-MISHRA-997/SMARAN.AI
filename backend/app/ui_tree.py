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
"""
from __future__ import annotations

import json
import subprocess
import sys
from typing import Any, Dict, List, Optional

MAX_ELEMENTS = 90

# One script for both jobs. The control list is walked in the same order both
# times, so an index from "list" names the same control in "act" - and the
# name is checked as well, in case the window changed in between.
_SCRIPT = r"""
# Inputs come in the environment: arguments after -Command are re-split at
# spaces, so "Rename this PC" arrived as "Rename".
$Mode = if ($env:UIA_MODE) { $env:UIA_MODE } else { 'list' }
$Index = if ($env:UIA_INDEX) { [int]$env:UIA_INDEX } else { -1 }
$Expect = [string]$env:UIA_EXPECT
$Text = [string]$env:UIA_TEXT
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
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);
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
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  public static string Title(IntPtr h) { var s = new System.Text.StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);
}
'@
$A = [System.Windows.Automation.AutomationElement]
$CT = [System.Windows.Automation.ControlType]
$wanted = @($CT::Button, $CT::MenuItem, $CT::ListItem, $CT::TabItem, $CT::Hyperlink, $CT::Edit,
            $CT::ComboBox, $CT::CheckBox, $CT::RadioButton, $CT::TreeItem, $CT::SplitButton, $CT::Document)
# The window being worked on: the one in front - unless that is SMARAN's own
# window (where Start was just pressed), in which case the next one down. The
# list used to be SMARAN's own buttons, and the model pressed "Dismiss".
$skip = @(([string]$env:UIA_SKIP).Split(',') | Where-Object { $_ })
function Own($h) { $t = [Fg]::Title($h); foreach ($s in $skip) { if ($t -eq $s -or $t.StartsWith($s + ' ')) { return $true } }; return $false }
$h = [Fg]::GetForegroundWindow()
$guard = 0
while ($h -ne [IntPtr]::Zero -and $guard -lt 400 -and ((Own $h) -or -not [Fg]::IsWindowVisible($h) -or [Fg]::IsIconic($h) -or -not [Fg]::Title($h))) {
  $h = [Fg]::GetWindow($h, 2); $guard++   # GW_HWNDNEXT: the next window down
}
if ($h -eq [IntPtr]::Zero) { $h = [Fg]::GetForegroundWindow() }
# Listing: the window worked on comes to the front, so the screenshot taken
# next shows the same window as this list. With SMARAN's window in front and
# the list from Settings behind it, the model believed neither and pressed
# the Start key ten times.
if ($Mode -eq 'list' -and $h -ne [Fg]::GetForegroundWindow()) {
  [Fg]::Front($h) | Out-Null
  Start-Sleep -Milliseconds 250
}
$win = $A::FromHandle($h)
$title = $win.Current.Name
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$found = New-Object System.Collections.ArrayList
function Walk($el, $depth) {
  if ($found.Count -ge __MAX__ -or $depth -gt 25) { return }
  $child = $walker.GetFirstChild($el)
  while ($child -ne $null -and $found.Count -lt __MAX__) {
    try {
      $c = $child.Current
      $r = $c.BoundingRectangle
      # Settings has controls placed nowhere (an empty or NaN rectangle):
      # not visible, and turning NaN into a coordinate stopped the whole list.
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
  [pscustomobject]@{ window = $title; elements = $out } | ConvertTo-Json -Compress -Depth 4
  exit 0
}
if ($Index -lt 0 -or $Index -ge $found.Count) { [pscustomobject]@{ ok = $false; error = "There is no control [$Index] in the window now." } | ConvertTo-Json -Compress; exit 0 }
$el = $found[$Index]; $c = $el.Current
if ($Expect -and $c.Name -ne $Expect) {
  [pscustomobject]@{ ok = $false; error = "The window changed: [$Index] is now '$($c.Name)', not '$Expect'. Nothing was pressed." } | ConvertTo-Json -Compress; exit 0
}
# Brought to the front first: pressed behind SMARAN's window it still works,
# but the next screenshot - and the check of the result - would show SMARAN.
[Fg]::Front($h) | Out-Null
Start-Sleep -Milliseconds 150
function Try-Pattern($p) { $o = $null; if ($el.TryGetCurrentPattern($p, [ref]$o)) { return $o } return $null }
try {
  if ($Mode -eq 'set_text') {
    $v = Try-Pattern ([System.Windows.Automation.ValuePattern]::Pattern)
    if ($v -and -not $v.Current.IsReadOnly) { $v.SetValue($Text); $how = 'set its text' }
    else { [pscustomobject]@{ ok = $false; error = "'$($c.Name)' does not take text that way - click it and type instead." } | ConvertTo-Json -Compress; exit 0 }
  } else {
    $inv = Try-Pattern ([System.Windows.Automation.InvokePattern]::Pattern)
    $sel = Try-Pattern ([System.Windows.Automation.SelectionItemPattern]::Pattern)
    $tog = Try-Pattern ([System.Windows.Automation.TogglePattern]::Pattern)
    $exp = Try-Pattern ([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    if ($inv) { $inv.Invoke(); $how = 'pressed' }
    elseif ($sel) { $sel.Select(); $how = 'selected' }
    elseif ($tog) { $tog.Toggle(); $how = 'toggled' }
    elseif ($exp) { if ($exp.Current.ExpandCollapseState -eq 'Expanded') { $exp.Collapse() } else { $exp.Expand() }; $how = 'expanded' }
    else {
      $r = $c.BoundingRectangle
      [Fg]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) | Out-Null
      [Fg]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero); [Fg]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero)
      $how = 'clicked its centre'
    }
  }
  [pscustomobject]@{ ok = $true; how = $how; name = $c.Name; type = $c.ControlType.ProgrammaticName.Replace('ControlType.', '') } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; error = "Windows would not do it: $($_.Exception.Message)" } | ConvertTo-Json -Compress
}
""".replace("__MAX__", str(MAX_ELEMENTS))


def _run(inputs: Dict[str, str], timeout: int = 20) -> Optional[Dict[str, Any]]:
    if sys.platform != "win32":
        return None
    import os
    env = {**os.environ, **{"UIA_" + k.upper(): str(v) for k, v in inputs.items()}}
    # SMARAN's own windows are never the one being worked on.
    env.setdefault("UIA_SKIP", os.environ.get("SMARAN_UIA_SKIP", "SMARAN.AI"))
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
             "-Command", "& {" + _SCRIPT + "}"],
            capture_output=True, text=True, timeout=timeout, encoding="utf-8", errors="replace",
            env=env, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        line = (out.stdout or "").strip().splitlines()
        return json.loads(line[-1]) if line else None
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def elements() -> Optional[Dict[str, Any]]:
    """{"window": title, "elements": [{"i", "name", "type", "x", "y"}, ...]}
    for the window in front, or None when it cannot be read."""
    got = _run({"mode": "list"})
    if not got:
        return None
    items = got.get("elements") or []
    if isinstance(items, dict):           # one element comes back as an object
        items = [items]
    got["elements"] = items
    return got


def operate(index: int, expect_name: str, text: Optional[str] = None) -> Dict[str, Any]:
    """Press (or, with text, fill) control `index` - if it is still the one
    called `expect_name`."""
    inputs = {"mode": "set_text" if text is not None else "press", "index": str(int(index)),
              "expect": expect_name or ""}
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
