# Reads the taskbar properties (System.AppUserModel.*) of a shortcut file or a window, for the Windows checks
# (windows-install-check.ps1, windows-icon-check.ps1). Dot-source it: . "$PSScriptRoot/windows-props.ps1"
#   [AppModel]::OfFile('C:\...\Taskdesk.lnk', 5)     System.AppUserModel.ID of the shortcut
#   [AppModel]::OfWindow($hwnd, 5)                    the window's own id (BrowserWindow.setAppDetails)
#   pid 2 RelaunchCommand, 3 RelaunchIconResource, 4 RelaunchDisplayNameResource, 5 ID
if (-not ('AppModel' -as [type])) {
  Add-Type @'
using System; using System.Runtime.InteropServices;
public static class AppModel {
  [StructLayout(LayoutKind.Sequential)] public struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] public struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(16)] public IntPtr p2; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPropertyStore {
    [PreserveSig] int GetCount(out uint c);
    [PreserveSig] int GetAt(uint i, out PROPERTYKEY k);
    [PreserveSig] int GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
    [PreserveSig] int SetValue(ref PROPERTYKEY k, ref PROPVARIANT v);
    [PreserveSig] int Commit();
  }
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHGetPropertyStoreFromParsingName(string path, IntPtr bc, int flags, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);
  static readonly Guid IID = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
  static readonly Guid FMTID = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
  static string Read(IPropertyStore s, uint pid) {
    if (s == null) return null;
    var k = new PROPERTYKEY { fmtid = FMTID, pid = pid };
    PROPVARIANT v;
    if (s.GetValue(ref k, out v) != 0) return null;
    return (v.vt == 31 && v.p != IntPtr.Zero) ? Marshal.PtrToStringUni(v.p) : null; // VT_LPWSTR
  }
  public static string OfWindow(IntPtr hwnd, uint pid) {
    var iid = IID; IPropertyStore s;
    return SHGetPropertyStoreForWindow(hwnd, ref iid, out s) == 0 ? Read(s, pid) : null;
  }
  public static string OfFile(string path, uint pid) {
    var iid = IID; IPropertyStore s;
    return SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 0, ref iid, out s) == 0 ? Read(s, pid) : null;
  }
}
'@
}
