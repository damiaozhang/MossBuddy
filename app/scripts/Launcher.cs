using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

[assembly: AssemblyTitle("MossBuddy")]
[assembly: AssemblyProduct("MossBuddy · MOSS-Live")]
[assembly: AssemblyDescription("MOSS-Live 桌面助手")]

internal static class Launcher {
    static readonly Assembly Self = Assembly.GetExecutingAssembly();
    static string Digest(Stream input) {
        using (var hash = SHA256.Create())
            return BitConverter.ToString(hash.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
    }
    static bool Valid(string root) {
        if (!Directory.Exists(root) || (File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0) return false;
        var files = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        using (var lines = new StreamReader(Self.GetManifestResourceStream("Manifest"))) {
            string line;
            while ((line = lines.ReadLine()) != null)
                files.Add(line.Substring(65).Replace('/', Path.DirectorySeparatorChar), line.Substring(0,64));
        }
        var dirs = new Stack<string>();
        dirs.Push(root);
        while (dirs.Count > 0) {
            foreach (var path in Directory.EnumerateFileSystemEntries(dirs.Pop())) {
                var attr = File.GetAttributes(path);
                if ((attr & FileAttributes.ReparsePoint) != 0) return false;
                if ((attr & FileAttributes.Directory) != 0) { dirs.Push(path); continue; }
                string name = path.Substring(root.Length + 1), expected;
                if (!files.TryGetValue(name, out expected)) return false;
                using (var file = File.OpenRead(path)) if (Digest(file) != expected) return false;
                files.Remove(name);
            }
        }
        return files.Count == 0;
    }
    static string Prepare() {
        string hash;
        using (var manifest = Self.GetManifestResourceStream("Manifest")) hash = Digest(manifest);
        var cache = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MossBuddy","runtime");
        Directory.CreateDirectory(cache);
        string root = Path.Combine(cache,hash.Substring(0,20));
        if (Valid(root)) return root;
        // Never overwrite a running or modified copy. Publish only a fully
        // unpacked and verified directory, including on simultaneous launches.
        if (Directory.Exists(root)) root += "-" + Guid.NewGuid().ToString("N");
        string temp = Path.Combine(cache, "stage-" + Guid.NewGuid().ToString("N"));
        using (var bytes = Self.GetManifestResourceStream("Bundle"))
        using (var archive = new ZipArchive(bytes, ZipArchiveMode.Read)) archive.ExtractToDirectory(temp);
        if (!Valid(temp)) throw new InvalidDataException();
        try { Directory.Move(temp,root); }
        catch (IOException) { if (!Valid(root)) throw; }
        return root;
    }
    [STAThread] static int Main(string[] args) {
        bool verify = args.Length == 1 && args[0] == "--verify-exe";
        try {
            string root = Prepare();
            var start = new ProcessStartInfo(Path.Combine(root,"MossBuddyDesktop.exe")) {
                WorkingDirectory = root, UseShellExecute = false,
                Arguments = verify ? "--verify-exe" : args.Length == 1 && args[0]=="--minimized" ? "--minimized" : ""
            };
            foreach (string name in new[]{"ELECTRON_RUN_AS_NODE","NODE_OPTIONS","NODE_PATH","ELECTRON_EXTRA_LAUNCH_ARGS"})
                Environment.SetEnvironmentVariable(name,null);
            Environment.SetEnvironmentVariable("MOSSBUDDY_VEYRA", Path.Combine(Path.GetDirectoryName(Self.Location), "Veyra.local.json"));
            // Lets the settings page explain where the active key came from.
            Environment.SetEnvironmentVariable("MOSSBUDDY_KEY_SOURCE",
                String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("MOSS_API_KEY")) ? "vault" : "environment");
            Environment.SetEnvironmentVariable("MOSSBUDDY_DATA_DIR", Path.Combine(Path.GetDirectoryName(Self.Location), "local-data"));
            if (verify) Environment.SetEnvironmentVariable("MOSS_API_KEY", null);
            else MossBuddySession.LoadForLaunch();
            using (var child = Process.Start(start)) {
                Environment.SetEnvironmentVariable("MOSS_API_KEY", null);
                if (!verify) return 0;
                if (!child.WaitForExit(60000)) { child.Kill(); return 3; }
                return child.ExitCode;
            }
        } catch (Exception error) {
            if (!verify) MessageBox.Show("启动失败。请检查本机磁盘空间和应用权限。\r\n" + error.GetType().Name, "MossBuddy", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 4;
        } finally { Environment.SetEnvironmentVariable("MOSS_API_KEY", null); }
    }
}
