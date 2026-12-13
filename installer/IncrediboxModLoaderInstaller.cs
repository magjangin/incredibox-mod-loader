// Incredibox ModLoader Installer (single exe, MelonLoader-style)
//
// Does what scripts/setup-game.ps1 does, without Node.js or Bandizip:
//   1. find the Steam Incredibox folder (registry + libraryfolders.vdf)
//   2. carve app-64.7z out of Incredibox_steam.exe (the NSIS wrapper stores it raw)
//   3. unpack it into <GameDir>\Modded with Windows tar.exe (libarchive, Win11),
//      falling back to 7-Zip or Bandizip when tar cannot read 7z (older Windows 10)
//   4. unpack resources\app.asar -> resources\app (app.asar renamed to app.asar.bak)
//   5. copy the embedded modloader\*.js and point package.json "main" at it
//   6. install the Steam launcher as Incredibox_steam.exe (original kept as .original.exe)
//
// The payload (modloader, sample mod, launcher source + prebuilt launcher) is embedded as
// manifest resources by scripts/build-installer.ps1. Built with the .NET Framework 4 csc.exe
// (C# 5): no string interpolation, no ?. operator.
//
// Command line (for scripting / tests; no window):
//   --install   [--game-dir <dir>] [--target <dir>] [--no-launcher]
//   --uninstall [--game-dir <dir>]
//   --status    [--game-dir <dir>]

using System;
using System.CodeDom.Compiler;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.CSharp;
using Microsoft.Win32;

static class Program
{
    [DllImport("kernel32.dll")] static extern bool AttachConsole(int pid);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length > 0) return RunCli(args);

        try { SetProcessDPIAware(); } catch { }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm());
        return 0;
    }

    static int RunCli(string[] args)
    {
        IntPtr h = GetStdHandle(-11);
        if (h == IntPtr.Zero || h == new IntPtr(-1)) AttachConsole(-1);

        string mode = null, gameDir = null, target = null;
        bool launcher = true;
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i];
            if (a == "--install" || a == "--uninstall" || a == "--status") mode = a.Substring(2);
            else if (a == "--no-launcher") launcher = false;
            else if (a == "--game-dir" && i + 1 < args.Length) gameDir = args[++i];
            else if (a == "--target" && i + 1 < args.Length) target = args[++i];
            else { Console.Error.WriteLine("Unknown argument: " + a); return 2; }
        }
        if (mode == null) { Console.Error.WriteLine("Use --install, --uninstall or --status."); return 2; }

        if (gameDir == null) gameDir = Installer.FindGameDir();
        if (gameDir == null) { Console.Error.WriteLine("Incredibox not found via Steam. Pass --game-dir <dir>."); return 1; }

        Installer inst = new Installer();
        inst.Log = delegate(string s) { Console.WriteLine(s); };
        inst.Progress = delegate(int p) { };
        try
        {
            if (mode == "status") { Console.WriteLine(Installer.DescribeStatus(gameDir)); return 0; }
            if (mode == "uninstall") { inst.Uninstall(gameDir); return 0; }
            inst.Install(gameDir, target, launcher);
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("ERROR: " + ex.Message);
            return 1;
        }
    }
}

// ----------------------------------------------------------------------------------------------
// Install / uninstall logic (UI-independent)
// ----------------------------------------------------------------------------------------------
partial class Installer
{
    public const string LauncherProduct = "Incredibox ModLoader Launcher";
    const string ResPrefix = "payload/";

    public Action<string> Log;
    public Action<int> Progress; // 0..100, -1 = indeterminate

    // ---------- discovery ----------

    public static string FindGameDir()
    {
        List<string> libs = new List<string>();
        string steamRoot = null;
        try
        {
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam"))
                if (k != null) steamRoot = k.GetValue("SteamPath") as string;
        }
        catch { }
        if (string.IsNullOrEmpty(steamRoot)) return null;
        steamRoot = steamRoot.Replace('/', '\\');
        libs.Add(steamRoot);
        string vdf = Path.Combine(steamRoot, @"steamapps\libraryfolders.vdf");
        if (File.Exists(vdf))
        {
            foreach (Match m in Regex.Matches(File.ReadAllText(vdf), "\"path\"\\s+\"([^\"]+)\""))
                libs.Add(m.Groups[1].Value.Replace(@"\\", @"\"));
        }
        foreach (string lib in libs)
        {
            string dir = Path.Combine(lib, @"steamapps\common\Incredibox");
            if (IsGameDir(dir))
            {
                string full = Path.GetFullPath(dir);
                if (full.Length > 1 && full[1] == ':') full = char.ToUpperInvariant(full[0]) + full.Substring(1);
                return full;
            }
        }
        return null;
    }

    public static bool IsGameDir(string dir)
    {
        if (string.IsNullOrEmpty(dir)) return false;
        return File.Exists(Path.Combine(dir, "Incredibox_steam.exe")) ||
               File.Exists(Path.Combine(dir, "Incredibox_steam.original.exe"));
    }

    public static bool IsLauncher(string path)
    {
        if (!File.Exists(path)) return false;
        try { return FileVersionInfo.GetVersionInfo(path).ProductName == LauncherProduct; }
        catch { return false; }
    }

    public static string EmbeddedLoaderVersion()
    {
        string js = ReadResourceText(ResPrefix + "modloader/main.js");
        return ParseLoaderVersion(js);
    }

    public static string InstalledLoaderVersion(string targetDir)
    {
        string p = Path.Combine(targetDir, @"resources\app\modloader\main.js");
        if (!File.Exists(p)) return null;
        return ParseLoaderVersion(File.ReadAllText(p));
    }

    static string ParseLoaderVersion(string js)
    {
        if (js == null) return null;
        Match m = Regex.Match(js, "LOADER_VERSION\\s*=\\s*['\"]([^'\"]+)['\"]");
        return m.Success ? m.Groups[1].Value : "?";
    }

    public static string DescribeStatus(string gameDir)
    {
        StringBuilder sb = new StringBuilder();
        string steamExe = Path.Combine(gameDir, "Incredibox_steam.exe");
        string target = Path.Combine(gameDir, "Modded");
        string installed = InstalledLoaderVersion(target);
        sb.AppendLine("게임 폴더: " + gameDir);
        if (IsLauncher(steamExe))
            sb.AppendLine("Steam 실행 파일: ModLoader 런처 (원본은 Incredibox_steam.original.exe)");
        else if (File.Exists(steamExe))
            sb.AppendLine("Steam 실행 파일: 원본 (Steam ▶ 플레이 = 바닐라 게임)");
        else
            sb.AppendLine("Steam 실행 파일: 없음");
        sb.Append("모드 로더: ");
        sb.Append(installed != null ? ("v" + installed + " 설치됨 (" + target + ")") : "설치 안 됨");
        return sb.ToString();
    }

    // ---------- uninstall ----------

    public void Uninstall(string gameDir)
    {
        AssertGameNotRunning(gameDir);
        string steamExe = Path.Combine(gameDir, "Incredibox_steam.exe");
        string original = Path.Combine(gameDir, "Incredibox_steam.original.exe");
        if (IsLauncher(steamExe))
        {
            if (!File.Exists(original))
                throw new InvalidOperationException("원본 백업이 없습니다: " + original +
                    "\nSteam에서 '게임 파일 무결성 검사'로 원본을 복구하세요.");
            File.Delete(steamExe);
            File.Move(original, steamExe);
            Log("원본 Incredibox_steam.exe를 복원했습니다. 이제 Steam ▶ 플레이는 바닐라 게임입니다.");
        }
        else
        {
            Log("Incredibox_steam.exe는 이미 원본입니다. 복원할 것이 없습니다.");
        }
        Log("모드 실행 환경(" + Path.Combine(gameDir, "Modded") + ")은 남겨 두었습니다. " +
            "Mods/ApkMods 저장 데이터가 들어 있으니 필요 없을 때만 직접 지우세요.");
    }

    // ---------- install ----------

    public void Install(string gameDir, string targetDir, bool installLauncher)
    {
        gameDir = Path.GetFullPath(gameDir);
        string defaultTarget = Path.Combine(gameDir, "Modded");
        if (string.IsNullOrEmpty(targetDir)) targetDir = defaultTarget;
        targetDir = Path.GetFullPath(targetDir);

        string steamExe = Path.Combine(gameDir, "Incredibox_steam.exe");
        string originalExe = Path.Combine(gameDir, "Incredibox_steam.original.exe");

        Progress(0);
        Log("[1/6] 게임 확인 중...");
        AssertGameNotRunning(gameDir);
        AssertGameNotRunning(targetDir);

        string sourceExe;
        if (IsLauncher(steamExe))
        {
            if (!File.Exists(originalExe))
                throw new InvalidOperationException("런처는 설치돼 있는데 원본 백업(" + originalExe + ")이 없습니다.\n" +
                    "Steam에서 '게임 파일 무결성 검사'를 한 뒤 다시 설치하세요.");
            sourceExe = originalExe;
        }
        else if (File.Exists(steamExe))
        {
            sourceExe = steamExe; // first install, or Steam updated/verified the game
        }
        else
        {
            throw new FileNotFoundException("Incredibox_steam.exe가 없습니다: " + steamExe);
        }
        Log("  게임 폴더: " + gameDir);
        Log("  설치 위치: " + targetDir);
        Log("  원본 파일: " + sourceExe);

        long[] arc = Find7z(sourceExe);
        if (arc == null)
            throw new InvalidOperationException("게임 실행 파일 안에서 app-64.7z를 찾지 못했습니다. 지원하지 않는 게임 버전일 수 있습니다.");
        Log("  내장 7z: 오프셋 " + arc[0] + ", " + (arc[1] / 1048576) + " MB");

        Directory.CreateDirectory(targetDir);
        string tmpDir = Path.Combine(targetDir, ".installer-tmp");
        DeleteDir(tmpDir);
        Directory.CreateDirectory(tmpDir);
        try
        {
            string archive = Path.Combine(tmpDir, "app-64.7z");
            Log("[2/6] app-64.7z 꺼내는 중...");
            CopyRange(sourceExe, arc[0], arc[1], archive, 2, 20);

            string resources = Path.Combine(targetDir, "resources");
            string asar = Path.Combine(resources, "app.asar");
            string asarBak = Path.Combine(resources, "app.asar.bak");
            string appDir = Path.Combine(resources, "app");
            if (File.Exists(asar)) File.Delete(asar); // leftover of an interrupted run

            Log("[3/6] 게임 런타임 압축 푸는 중 (1~2분 걸릴 수 있습니다)...");
            Progress(-1);
            Extract7z(archive, targetDir);
            if (!File.Exists(Path.Combine(targetDir, "Incredibox.exe")) || !File.Exists(asar))
                throw new InvalidOperationException("압축 해제 결과에 Incredibox.exe 또는 resources\\app.asar가 없습니다.");
            File.Delete(archive);

            Log("[4/6] resources\\app.asar 푸는 중...");
            DeleteDir(appDir);
            int count = ExtractAsar(asar, appDir, 60, 30);
            Log("  " + count + "개 파일");
            if (File.Exists(asarBak)) File.Delete(asarBak);
            File.Move(asar, asarBak);

            Log("[5/6] 모드 로더 설치 중...");
            string loaderDir = Path.Combine(appDir, "modloader");
            DeleteDir(loaderDir);
            int n = WriteResources(ResPrefix + "modloader/", loaderDir, true);
            Log("  modloader\\ " + n + "개 파일 (v" + EmbeddedLoaderVersion() + ")");
            PatchPackageJson(Path.Combine(appDir, "package.json"));
            string mods = Path.Combine(targetDir, "Mods");
            Directory.CreateDirectory(mods);
            Directory.CreateDirectory(Path.Combine(targetDir, "ApkMods"));
            string sample = Path.Combine(mods, "hello-mod");
            if (!Directory.Exists(sample))
            {
                WriteResources(ResPrefix + "mods/hello-mod/", sample, true);
                Log("  예제 모드 Mods\\hello-mod 설치");
            }
            Progress(95);

            if (!installLauncher)
            {
                Log("[6/6] 런처 설치 건너뜀. 실행: " + Path.Combine(targetDir, "Incredibox.exe"));
            }
            else if (!string.Equals(targetDir.TrimEnd('\\'), defaultTarget.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            {
                Log("[6/6] 런처는 <게임 폴더>\\Modded 설치일 때만 지원합니다. 건너뜀. 실행: " +
                    Path.Combine(targetDir, "Incredibox.exe"));
            }
            else
            {
                Log("[6/6] Steam 런처 설치 중 (원본은 Incredibox_steam.original.exe로 보관)...");
                string built = BuildLauncher(tmpDir, Path.Combine(appDir, @"src\favicon.ico"));
                if (!IsLauncher(steamExe))
                {
                    if (File.Exists(originalExe)) File.Delete(originalExe);
                    File.Move(steamExe, originalExe);
                }
                File.Copy(built, steamExe, true);
                Log("  Steam ▶ 플레이 → 모드 로더 실행. Shift를 누른 채 실행하면 원본 게임.");
            }
        }
        finally
        {
            try { DeleteDir(tmpDir); } catch { }
        }
        Progress(100);
        Log("완료! 게임 왼쪽 아래에 'ModLoader v" + EmbeddedLoaderVersion() + " … [F10]' 배지가 보이면 성공입니다.");
    }

    // ---------- helpers: processes ----------

    static void AssertGameNotRunning(string dir)
    {
        string full = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
        foreach (Process p in Process.GetProcesses())
        {
            try
            {
                if (!p.ProcessName.StartsWith("Incredibox", StringComparison.OrdinalIgnoreCase)) continue;
                string path = p.MainModule.FileName;
                if (path != null && path.StartsWith(full, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("Incredibox가 실행 중입니다 (" + path + ").\n게임을 닫고 다시 시도하세요.");
            }
            catch (InvalidOperationException) { throw; }
            catch { }
            finally { p.Dispose(); }
        }
    }
}
