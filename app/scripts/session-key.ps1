# One application-specific generic credential. Session or this Windows user
# on this PC only. No enumeration, roaming, plaintext file export or key output.
if (-not ('MossBuddySession' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Security;
using System.ComponentModel;
public static class MossBuddySession {
  const string Target = "MossBuddy/Community/api.moss.cn";
  const uint Generic = 1, Session = 1, Local = 2;
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct Credential {
    public uint Flags,Type;
    public string TargetName,Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint Size;
    public IntPtr Blob;
    public uint Persist,Count;
    public IntPtr Attributes;
    public string Alias,User;
  }
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
  static extern bool CredWriteW(ref Credential credential,uint flags);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
  static extern bool CredReadW(string target,uint type,uint flags,out IntPtr data);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
  static extern bool CredDeleteW(string target,uint type,uint flags);
  [DllImport("advapi32.dll")]
  static extern void CredFree(IntPtr data);
  public static void Remember(SecureString secret) { Store(secret,Session); }
  public static void RememberHere(SecureString secret) { Store(secret,Local); }
  private static void Store(SecureString secret,uint scope) {
    if(secret.Length==0 || secret.Length>1024)throw new ArgumentException();
    var c = new Credential { Type=Generic, TargetName=Target, User="MossBuddy",
      Persist=scope, Size=(uint)(secret.Length*2), Blob=Marshal.SecureStringToCoTaskMemUnicode(secret) };
    try {
      if(!CredWriteW(ref c,0))throw new Win32Exception(Marshal.GetLastWin32Error());
    } finally {Marshal.ZeroFreeCoTaskMemUnicode(c.Blob);}
  }
  public static void LoadForLaunch() {
    if(!String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("MOSS_API_KEY")))return;
    IntPtr p;
    if(!CredReadW(Target,Generic,0,out p))return;
    try {
      var c = (Credential)Marshal.PtrToStructure(p,typeof(Credential));
      if((c.Persist==Session || c.Persist==Local) && c.Size>0 && c.Size<=2048 && c.Size%2==0)
        Environment.SetEnvironmentVariable("MOSS_API_KEY",Marshal.PtrToStringUni(c.Blob,(int)c.Size/2));
    } finally {CredFree(p);}
  }
  public static void Forget() {
    if(!CredDeleteW(Target,Generic,0)) {
      int code=Marshal.GetLastWin32Error();
      if(code!=1168)throw new Win32Exception(code);
    }
  }
}
'@
}
