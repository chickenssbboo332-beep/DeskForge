// window-helper.cs
// ----------------
// The small piece of C# that lets DeskForge see and move other apps'
// windows, and restyle the Windows taskbar. Electron can't do these things
// by itself, so window-helper.js starts ONE PowerShell, hands it this code
// (PowerShell compiles it with Add-Type) and then asks questions, one line
// at a time:
//
//   state                      -> mouse position, buttons, and the active window
//   list                       -> every normal app window that is open
//   move <id> <x> <y> <w> <h>  -> put a window exactly there (screen pixels)
//   taskbar <mode> <colour>    -> make the taskbar clear / tinted / blurred
//   keys <name>                -> press a Windows shortcut (e.g. show-desktop)
//   wallpaper <id>             -> tuck a DeskForge window behind the desktop
//                                 icons, for live wallpapers
//
// Every answer is one line of JSON: {"ok":true,"value":...}.
//
// All positions are real screen pixels (this helper is "DPI aware"), so the
// JavaScript side converts them to Electron's own units.
//
// Written for the C# 5 compiler that comes with Windows PowerShell 5.1, so it
// avoids newer C# features such as $"..." strings.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class DeskForgeWindows
{
    // ---- Windows types ----------------------------------------------------

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct GUITHREADINFO
    {
        public int cbSize;
        public int flags;
        public IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret;
        public RECT rcCaret;
    }

    // How the taskbar is drawn (an undocumented but widely used Windows API).
    [StructLayout(LayoutKind.Sequential)]
    public struct AccentPolicy
    {
        public int AccentState;   // 0 normal, 2 coloured glass, 3 blur, 4 acrylic
        public int AccentFlags;
        public int GradientColor; // AABBGGRR
        public int AnimationId;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct WindowCompositionAttributeData
    {
        public int Attribute;
        public IntPtr Data;
        public int SizeOfData;
    }

    public delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

    // ---- Windows functions ------------------------------------------------

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out RECT value, int size);
    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetWindowAttributeInt(IntPtr hwnd, int attribute, out int value, int size);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint threadId, ref GUITHREADINFO info);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint command);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern int SetWindowCompositionAttribute(IntPtr hwnd, ref WindowCompositionAttributeData data);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern bool LockWorkStation();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string className, string title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string className, string title);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr child, IntPtr parent);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr hwnd, ref POINT point);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint key, byte alpha, uint flags);

    const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    const int DWMWA_CLOAKED = 14;
    const int GUI_INMOVESIZE = 0x2;
    const int GWL_EXSTYLE = -20;
    const int WS_EX_TOOLWINDOW = 0x80;
    const uint GW_OWNER = 4;
    const int SW_RESTORE = 9;
    const uint SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10;
    const int WCA_ACCENT_POLICY = 19;

    static bool started;
    static readonly Dictionary<uint, string> exeNames = new Dictionary<uint, string>();

    // ---- The command line -------------------------------------------------

    public static string Run(string line)
    {
        if (!started)
        {
            started = true;
            // Per-monitor DPI aware: positions are real pixels on every screen.
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { }
        }
        string[] parts = line.Trim().Split(' ');
        switch (parts[0])
        {
            case "ping": return Ok("true");
            case "state": return Ok(State());
            case "list": return Ok(List());
            case "move":
                if (parts.Length < 6) return Error("move needs an id and a rectangle");
                return Ok(Move(ParseHandle(parts[1]), int.Parse(parts[2]), int.Parse(parts[3]), int.Parse(parts[4]), int.Parse(parts[5])) ? "true" : "false");
            case "taskbar":
                if (parts.Length < 3) return Error("taskbar needs a mode and a colour");
                return Ok(Taskbar(int.Parse(parts[1]), (int)uint.Parse(parts[2])).ToString());
            case "wallpaper":
                if (parts.Length < 2) return Error("wallpaper needs a window id");
                return Ok(Quote(Wallpaper(ParseHandle(parts[1]))));
            case "keys":
                if (parts.Length < 2) return Error("keys needs a name");
                return Ok(Keys(parts[1]) ? "true" : "false");
            default: return Error("unknown command");
        }
    }

    // ---- state ------------------------------------------------------------

    static string State()
    {
        POINT cursor;
        GetCursorPos(out cursor);
        IntPtr active = GetForegroundWindow();
        bool moving = false;
        if (active != IntPtr.Zero)
        {
            uint pid;
            uint thread = GetWindowThreadProcessId(active, out pid);
            GUITHREADINFO info = new GUITHREADINFO();
            info.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
            if (GetGUIThreadInfo(thread, ref info)) moving = (info.flags & GUI_INMOVESIZE) != 0;
        }
        StringBuilder json = new StringBuilder();
        json.Append("{\"cursor\":{\"x\":").Append(cursor.X).Append(",\"y\":").Append(cursor.Y).Append('}');
        json.Append(",\"mouseDown\":").Append(IsDown(0x01) ? "true" : "false");
        json.Append(",\"shift\":").Append(IsDown(0x10) ? "true" : "false");
        json.Append(",\"moving\":").Append(moving ? "true" : "false");
        json.Append(",\"active\":").Append(active == IntPtr.Zero ? "null" : Describe(active));
        json.Append('}');
        return json.ToString();
    }

    static bool IsDown(int key)
    {
        return (GetAsyncKeyState(key) & 0x8000) != 0;
    }

    // ---- list -------------------------------------------------------------

    static string List()
    {
        List<string> windows = new List<string>();
        EnumWindows(delegate (IntPtr hwnd, IntPtr unused)
        {
            if (IsAppWindow(hwnd)) windows.Add(Describe(hwnd));
            return true;
        }, IntPtr.Zero);
        return "[" + string.Join(",", windows.ToArray()) + "]";
    }

    // A window you'd see in Alt+Tab: visible, has a title, not a tool window,
    // not owned by another window and not "cloaked" (hidden on another
    // virtual desktop, or a suspended Store app).
    static bool IsAppWindow(IntPtr hwnd)
    {
        if (!IsWindowVisible(hwnd) || GetWindow(hwnd, GW_OWNER) != IntPtr.Zero) return false;
        if ((GetWindowLong(hwnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return false;
        if (Title(hwnd).Length == 0) return false;
        int cloaked;
        if (DwmGetWindowAttributeInt(hwnd, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) return false;
        return true;
    }

    static string Describe(IntPtr hwnd)
    {
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        RECT r = Bounds(hwnd);
        StringBuilder json = new StringBuilder();
        json.Append("{\"id\":\"").Append(hwnd.ToInt64()).Append('"');
        json.Append(",\"pid\":").Append(pid);
        json.Append(",\"exe\":").Append(Quote(ExeName(pid)));
        json.Append(",\"title\":").Append(Quote(Title(hwnd)));
        json.Append(",\"className\":").Append(Quote(ClassName(hwnd)));
        json.Append(",\"bounds\":{\"x\":").Append(r.Left).Append(",\"y\":").Append(r.Top);
        json.Append(",\"width\":").Append(r.Right - r.Left).Append(",\"height\":").Append(r.Bottom - r.Top).Append('}');
        json.Append(",\"maximized\":").Append(IsZoomed(hwnd) ? "true" : "false");
        json.Append(",\"minimized\":").Append(IsIconic(hwnd) ? "true" : "false");
        json.Append('}');
        return json.ToString();
    }

    // The visible frame of a window. GetWindowRect includes an invisible
    // resize border on Windows 10/11, so ask the compositor (DWM) first.
    static RECT Bounds(IntPtr hwnd)
    {
        RECT r;
        if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) != 0)
        {
            GetWindowRect(hwnd, out r);
        }
        return r;
    }

    static string Title(IntPtr hwnd)
    {
        StringBuilder text = new StringBuilder(256);
        GetWindowText(hwnd, text, text.Capacity);
        return text.ToString();
    }

    static string ClassName(IntPtr hwnd)
    {
        StringBuilder text = new StringBuilder(256);
        GetClassName(hwnd, text, text.Capacity);
        return text.ToString();
    }

    static string ExeName(uint pid)
    {
        string name;
        if (exeNames.TryGetValue(pid, out name)) return name;
        try { name = Process.GetProcessById((int)pid).ProcessName; } catch (Exception) { name = ""; }
        if (exeNames.Count > 500) exeNames.Clear();
        exeNames[pid] = name;
        return name;
    }

    // ---- move -------------------------------------------------------------

    // Put a window's VISIBLE frame at x, y, width, height.
    static bool Move(IntPtr hwnd, int x, int y, int width, int height)
    {
        if (!IsWindow(hwnd)) return false;
        if (IsZoomed(hwnd) || IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
        // Work out the invisible border so the visible edges land exactly.
        RECT outer, frame;
        GetWindowRect(hwnd, out outer);
        frame = Bounds(hwnd);
        int left = frame.Left - outer.Left, top = frame.Top - outer.Top;
        int right = outer.Right - frame.Right, bottom = outer.Bottom - frame.Bottom;
        return SetWindowPos(hwnd, IntPtr.Zero, x - left, y - top, width + left + right, height + top + bottom,
            SWP_NOZORDER | SWP_NOACTIVATE);
    }

    static IntPtr ParseHandle(string text)
    {
        return new IntPtr(long.Parse(text));
    }

    // ---- taskbar ----------------------------------------------------------

    // mode: 0 normal, 2 coloured glass, 3 blur, 4 acrylic. colour: AABBGGRR.
    // Returns how many taskbars were changed (one per screen).
    static int Taskbar(int mode, int colour)
    {
        int changed = 0;
        EnumWindows(delegate (IntPtr hwnd, IntPtr unused)
        {
            string name = ClassName(hwnd);
            if (name == "Shell_TrayWnd" || name == "Shell_SecondaryTrayWnd")
            {
                AccentPolicy accent = new AccentPolicy();
                accent.AccentState = mode;
                accent.AccentFlags = mode == 0 ? 0 : 2; // 2 = use GradientColor
                accent.GradientColor = colour;
                int size = Marshal.SizeOf(typeof(AccentPolicy));
                IntPtr memory = Marshal.AllocHGlobal(size);
                try
                {
                    Marshal.StructureToPtr(accent, memory, false);
                    WindowCompositionAttributeData data = new WindowCompositionAttributeData();
                    data.Attribute = WCA_ACCENT_POLICY;
                    data.Data = memory;
                    data.SizeOfData = size;
                    if (SetWindowCompositionAttribute(hwnd, ref data) != 0) changed++;
                }
                finally
                {
                    Marshal.FreeHGlobal(memory);
                }
            }
            return true;
        }, IntPtr.Zero);
        return changed;
    }

    // ---- wallpaper --------------------------------------------------------

    // Live wallpapers: put one of DeskForge's own windows BEHIND the desktop
    // icons, where the wallpaper normally is. This is the same trick other
    // live wallpaper apps use:
    //
    //   1. Send Progman (the desktop) the undocumented message 0x052C. That
    //      asks Windows to split the desktop into two layers: the icons, and
    //      a "WorkerW" window under them that normally paints the wallpaper.
    //   2. Make our window a child of that bottom layer.
    //
    // Windows 11 24H2 changed where the WorkerW lives (it is now inside
    // Progman), so both layouts are handled. The answer says which one was
    // used: "workerw" or "progman", or "none: <why>" if it didn't work.
    // The window keeps its place on screen.
    static string Wallpaper(IntPtr hwnd)
    {
        if (!IsWindow(hwnd)) return "none: not a window";
        IntPtr progman = FindWindow("Progman", null);
        if (progman == IntPtr.Zero) return "none: no desktop (Progman) found";

        RECT screenRect;
        GetWindowRect(hwnd, out screenRect);

        // Explorer makes the WorkerW while it handles the message, but give
        // it a few tries in case it is busy.
        IntPtr worker = IntPtr.Zero;
        IntPtr innerWorker = IntPtr.Zero;
        for (int attempt = 0; attempt < 5 && worker == IntPtr.Zero && innerWorker == IntPtr.Zero; attempt++)
        {
            IntPtr ignored;
            SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(0x1), 0, 1000, out ignored);
            SendMessageTimeout(progman, 0x052C, IntPtr.Zero, IntPtr.Zero, 0, 1000, out ignored);
            innerWorker = FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);
            worker = FindTopWorker();
            if (worker == IntPtr.Zero && innerWorker == IntPtr.Zero) System.Threading.Thread.Sleep(150);
        }

        // Windows 11 24H2 and later: Progman holds both the icons
        // (SHELLDLL_DefView) and the WorkerW. Our window goes between them.
        if (innerWorker != IntPtr.Zero)
        {
            IntPtr icons = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            // Children of Progman must be "layered" to be drawn here; alpha 255 = fully visible.
            SetWindowLong(hwnd, GWL_EXSTYLE, GetWindowLong(hwnd, GWL_EXSTYLE) | 0x80000);
            SetLayeredWindowAttributes(hwnd, 0, 255, 0x2);
            SetParent(hwnd, progman);
            PlaceInParent(hwnd, progman, screenRect, icons);
            SetWindowPos(innerWorker, hwnd, 0, 0, 0, 0, 0x1 | 0x2 | SWP_NOACTIVATE);
            return ParentOf(hwnd) == progman ? "progman" : "none: Windows refused (Progman)";
        }

        // Windows 10 and Windows 11 before 24H2: the WorkerW is a top-level
        // window just after the one that holds the icons.
        if (worker == IntPtr.Zero)
        {
            IntPtr iconsInProgman = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            return iconsInProgman == IntPtr.Zero
                ? "none: no desktop icon layer found"
                : "none: Windows didn't make a wallpaper layer (WorkerW)";
        }
        SetParent(hwnd, worker);
        PlaceInParent(hwnd, worker, screenRect, IntPtr.Zero);
        return ParentOf(hwnd) == worker ? "workerw" : "none: Windows refused (WorkerW)";
    }

    // The window's real parent. (GetParent() gives the "owner" for pop-up
    // windows like Electron's, which isn't what we want here.)
    static IntPtr ParentOf(IntPtr hwnd)
    {
        return GetAncestor(hwnd, 1); // 1 = GA_PARENT
    }

    // The top-level WorkerW just after the window that holds the icons.
    static IntPtr FindTopWorker()
    {
        IntPtr worker = IntPtr.Zero;
        EnumWindows(delegate (IntPtr top, IntPtr unused)
        {
            if (FindWindowEx(top, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
            {
                worker = FindWindowEx(IntPtr.Zero, top, "WorkerW", null);
            }
            return true;
        }, IntPtr.Zero);
        return worker;
    }

    // A child window's position is measured from its parent's corner, so
    // turn the screen position into one inside the parent.
    static void PlaceInParent(IntPtr hwnd, IntPtr parent, RECT screenRect, IntPtr below)
    {
        POINT corner = new POINT();
        corner.X = screenRect.Left;
        corner.Y = screenRect.Top;
        ScreenToClient(parent, ref corner);
        uint flags = SWP_NOACTIVATE | (below == IntPtr.Zero ? SWP_NOZORDER : 0);
        SetWindowPos(hwnd, below, corner.X, corner.Y, screenRect.Right - screenRect.Left, screenRect.Bottom - screenRect.Top, flags);
    }

    // ---- keys -------------------------------------------------------------

    // Press a Windows shortcut. Only these names are allowed.
    static bool Keys(string name)
    {
        const byte WIN = 0x5B;
        switch (name)
        {
            case "show-desktop": Press(WIN, 0x44); return true; // Win+D
            case "task-view": Press(WIN, 0x09); return true;    // Win+Tab
            case "start": Press(WIN, 0); return true;           // Win
            case "quick-settings": Press(WIN, 0x41); return true; // Win+A
            case "notifications": Press(WIN, 0x4E); return true;  // Win+N
            case "search": Press(WIN, 0x53); return true;       // Win+S
            case "lock": return LockWorkStation();
            default: return false;
        }
    }

    static void Press(byte modifier, byte key)
    {
        const uint KEYUP = 0x2;
        keybd_event(modifier, 0, 0, UIntPtr.Zero);
        if (key != 0)
        {
            keybd_event(key, 0, 0, UIntPtr.Zero);
            keybd_event(key, 0, KEYUP, UIntPtr.Zero);
        }
        keybd_event(modifier, 0, KEYUP, UIntPtr.Zero);
    }

    // ---- JSON -------------------------------------------------------------

    static string Ok(string value)
    {
        return "{\"ok\":true,\"value\":" + value + "}";
    }

    public static string Error(string message)
    {
        return "{\"ok\":false,\"error\":" + Quote(message) + "}";
    }

    static string Quote(string text)
    {
        StringBuilder json = new StringBuilder("\"");
        foreach (char c in text ?? "")
        {
            if (c == '"') json.Append("\\\"");
            else if (c == '\\') json.Append("\\\\");
            else if (c < 0x20) json.Append("\\u").Append(((int)c).ToString("x4"));
            else json.Append(c);
        }
        return json.Append('"').ToString();
    }
}
