using System;
using System.IO;
using System.Security;

// Credential Manager access for the desktop app. The key arrives on stdin and
// is never echoed. 0 saved or removed, 2 rejected input, 4 system failure.
internal static class Account {
  static int Main(string[] args) {
    if (args.Length!=1) return 2;
    try {
      if (args[0]=="--forget") { MossBuddySession.Forget(); return 0; }
      if (args[0]!="--store") return 2;
      using (var secret=new SecureString())
      using (var input=Console.OpenStandardInput()) {
        int value;
        while ((value=input.ReadByte())>=0) {
          if (value<=32 || value>=127 || secret.Length>=512) return 2;
          secret.AppendChar((char)value);
        }
        if (secret.Length<12) return 2;
        MossBuddySession.RememberHere(secret);
        return 0;
      }
    } catch { return 4; }
  }
}
