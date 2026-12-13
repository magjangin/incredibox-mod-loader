using System;
using System.CodeDom.Compiler;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.CSharp;

partial class Installer
{
    // ---------- helpers: 7z inside the NSIS wrapper ----------

    static readonly byte[] Sig7z = { 0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C };

    // Returns { offset, length } of the first valid 7z archive in the file, or null.
    // electron-builder stores $PLUGINSDIR\app-64.7z uncompressed in the NSIS data block,
    // so the archive bytes appear verbatim. A hit is accepted only if the start-header CRC
    // matches and the archive end fits in the file.
    public static long[] Find7z(string path)
    {
        using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16))
        {
            long fileLen = fs.Length;
            byte[] buf = new byte[4 << 20];
            long basePos = 0;
            int carry = 0;
            while (true)
            {
                int read = fs.Read(buf, carry, buf.Length - carry);
                int len = carry + read;
                if (len < 32) return null;
                for (int i = 0; i + 32 <= len; i++)
                {
                    if (buf[i] != 0x37 || buf[i + 1] != 0x7A || buf[i + 2] != 0xBC ||
                        buf[i + 3] != 0xAF || buf[i + 4] != 0x27 || buf[i + 5] != 0x1C) continue;
                    if (buf[i + 6] != 0) continue; // major version 0
                    uint crc = BitConverter.ToUInt32(buf, i + 8);
                    if (Crc32(buf, i + 12, 20) != crc) continue;
                    long nextOff = BitConverter.ToInt64(buf, i + 12);
                    long nextSize = BitConverter.ToInt64(buf, i + 20);
                    long start = basePos + i;
                    long total = 32 + nextOff + nextSize;
                    if (nextOff < 0 || nextSize <= 0 || start + total > fileLen) continue;
                    return new long[] { start, total };
                }
                if (read == 0) return null;
                carry = 31;
                Buffer.BlockCopy(buf, len - carry, buf, 0, carry);
                basePos += len - carry;
            }
        }
    }

    static uint[] crcTable;
    static uint Crc32(byte[] data, int off, int len)
    {
        if (crcTable == null)
        {
            uint[] t = new uint[256];
            for (uint n = 0; n < 256; n++)
            {
                uint c = n;
                for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
                t[n] = c;
            }
            crcTable = t;
        }
        uint crc = 0xFFFFFFFFu;
        for (int i = off; i < off + len; i++) crc = crcTable[(crc ^ data[i]) & 0xFF] ^ (crc >> 8);
        return crc ^ 0xFFFFFFFFu;
    }

    void CopyRange(string src, long offset, long length, string dest, int pFrom, int pSpan)
    {
        using (FileStream i = new FileStream(src, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16))
        using (FileStream o = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
        {
            i.Position = offset;
            byte[] buf = new byte[1 << 20];
            long left = length;
            int lastPct = -1;
            while (left > 0)
            {
                int n = i.Read(buf, 0, (int)Math.Min(buf.Length, left));
                if (n <= 0) throw new EndOfStreamException("게임 실행 파일을 끝까지 읽지 못했습니다.");
                o.Write(buf, 0, n);
                left -= n;
                int pct = pFrom + (int)(pSpan * (length - left) / length);
                if (pct != lastPct) { Progress(pct); lastPct = pct; }
            }
        }
    }

    void Extract7z(string archive, string dest)
    {
        List<string[]> tries = new List<string[]>(); // { label, exe, args }
        string sys = Environment.SystemDirectory;
        string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        string a = Quote(archive), d = Quote(dest);
        foreach (string tar in new string[] { Path.Combine(sys, "tar.exe"), Path.Combine(winDir, @"Sysnative\tar.exe") })
            if (File.Exists(tar)) { tries.Add(new string[] { "Windows tar", tar, "-xf " + a + " -C " + d }); break; }

        List<string> pf = new List<string>();
        foreach (string v in new string[] { Environment.GetEnvironmentVariable("ProgramW6432"),
                                            Environment.GetEnvironmentVariable("ProgramFiles"),
                                            Environment.GetEnvironmentVariable("ProgramFiles(x86)") })
            if (!string.IsNullOrEmpty(v) && !pf.Contains(v)) pf.Add(v);
        foreach (string root in pf)
        {
            string z = Path.Combine(root, @"7-Zip\7z.exe");
            if (File.Exists(z)) { tries.Add(new string[] { "7-Zip", z, "x -y -o" + d + " " + a }); break; }
        }
        string bzEnv = Environment.GetEnvironmentVariable("BANDIZIP");
        List<string> bzs = new List<string>();
        if (!string.IsNullOrEmpty(bzEnv)) bzs.Add(bzEnv);
        foreach (string root in pf) bzs.Add(Path.Combine(root, @"Bandizip\bz.exe"));
        foreach (string bz in bzs)
            if (File.Exists(bz)) { tries.Add(new string[] { "Bandizip", bz, "x -y -o:" + d + " " + a }); break; }

        if (tries.Count == 0)
            throw new InvalidOperationException("7z 압축을 풀 도구가 없습니다. Windows 11의 tar.exe, 7-Zip 또는 Bandizip이 필요합니다.");

        StringBuilder errors = new StringBuilder();
        foreach (string[] t in tries)
        {
            Log("  압축 해제 도구: " + t[0] + " (" + t[1] + ")");
            string output;
            int code = Run(t[1], t[2], out output);
            if (code == 0 && File.Exists(Path.Combine(dest, @"resources\app.asar"))) return;
            string msg = t[0] + " 실패 (종료 코드 " + code + ")" + (output.Length > 0 ? ": " + Trim(output, 400) : "");
            Log("  " + msg);
            errors.AppendLine(msg);
        }
        throw new InvalidOperationException("app-64.7z 압축 해제 실패.\n" + errors +
            "\nWindows 10이라면 7-Zip(https://7-zip.org) 또는 Bandizip을 설치한 뒤 다시 시도하세요.");
    }

    static int Run(string exe, string args, out string output)
    {
        ProcessStartInfo psi = new ProcessStartInfo(exe, args);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        StringBuilder sb = new StringBuilder();
        object gate = new object();
        using (Process p = new Process())
        {
            p.StartInfo = psi;
            DataReceivedEventHandler h = delegate(object s, DataReceivedEventArgs e)
            {
                if (e.Data == null) return;
                lock (gate) { if (sb.Length < 8000) sb.AppendLine(e.Data); }
            };
            p.OutputDataReceived += h;
            p.ErrorDataReceived += h;
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            p.WaitForExit();
            lock (gate) output = sb.ToString().Trim();
            return p.ExitCode;
        }
    }

    // ---------- helpers: ASAR ----------

    // ASAR = Pickle header: uint32 4, uint32 headerSize, uint32 payload, uint32 jsonLen, json.
    // File data starts at 8 + headerSize; node.offset (string) is relative to that.
    int ExtractAsar(string asarPath, string destDir, int pFrom, int pSpan)
    {
        string destFull = Path.GetFullPath(destDir).TrimEnd('\\') + "\\";
        string unpackedRoot = asarPath + ".unpacked";
        using (FileStream fs = new FileStream(asarPath, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16))
        {
            byte[] head = new byte[16];
            ReadExact(fs, head, 16);
            uint hdrSize = BitConverter.ToUInt32(head, 4);
            int jsonLen = (int)BitConverter.ToUInt32(head, 12);
            long dataBase = 8 + (long)hdrSize;
            byte[] json = new byte[jsonLen];
            ReadExact(fs, json, jsonLen);
            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = int.MaxValue;
            js.RecursionLimit = 1000;
            Dictionary<string, object> root = js.DeserializeObject(Encoding.UTF8.GetString(json)) as Dictionary<string, object>;
            if (root == null) throw new InvalidDataException("app.asar 헤더를 읽지 못했습니다.");

            List<KeyValuePair<string, Dictionary<string, object>>> files = new List<KeyValuePair<string, Dictionary<string, object>>>();
            Collect(root, "", files);
            Directory.CreateDirectory(destDir);
            byte[] buf = new byte[1 << 20];
            int done = 0;
            foreach (KeyValuePair<string, Dictionary<string, object>> f in files)
            {
                string rel = f.Key;
                Dictionary<string, object> node = f.Value;
                string outPath = Path.GetFullPath(Path.Combine(destDir, rel));
                if (!outPath.StartsWith(destFull, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("app.asar에 잘못된 경로가 있습니다: " + rel);
                Directory.CreateDirectory(Path.GetDirectoryName(outPath));

                if (node.ContainsKey("link"))
                {
                    Log("  (심볼릭 링크 건너뜀: " + rel + ")");
                }
                else if (node.ContainsKey("unpacked") && Convert.ToBoolean(node["unpacked"]))
                {
                    string src = Path.Combine(unpackedRoot, rel);
                    if (File.Exists(src)) File.Copy(src, outPath, true);
                    else Log("  (unpacked 파일 없음: " + rel + ")");
                }
                else
                {
                    long size = node.ContainsKey("size") ? Convert.ToInt64(node["size"]) : 0;
                    long offset = node.ContainsKey("offset") ? Convert.ToInt64(node["offset"]) : 0;
                    using (FileStream o = new FileStream(outPath, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
                    {
                        fs.Position = dataBase + offset;
                        long left = size;
                        while (left > 0)
                        {
                            int n = fs.Read(buf, 0, (int)Math.Min(buf.Length, left));
                            if (n <= 0) throw new EndOfStreamException("app.asar가 잘려 있습니다: " + rel);
                            o.Write(buf, 0, n);
                            left -= n;
                        }
                    }
                }
                done++;
                if ((done & 31) == 0) Progress(pFrom + pSpan * done / files.Count);
            }
            return done;
        }
    }

    static void Collect(Dictionary<string, object> node, string rel, List<KeyValuePair<string, Dictionary<string, object>>> outList)
    {
        Dictionary<string, object> children = node.ContainsKey("files") ? node["files"] as Dictionary<string, object> : null;
        if (children == null)
        {
            outList.Add(new KeyValuePair<string, Dictionary<string, object>>(rel, node));
            return;
        }
        foreach (KeyValuePair<string, object> c in children)
        {
            string name = c.Key;
            if (name.Length == 0 || name == "." || name == ".." || name.IndexOfAny(new char[] { '/', '\\', ':' }) >= 0 ||
                name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
                throw new InvalidDataException("app.asar에 잘못된 파일 이름이 있습니다: " + name);
            Dictionary<string, object> child = c.Value as Dictionary<string, object>;
            if (child == null) continue;
            Collect(child, rel.Length == 0 ? name : rel + "\\" + name, outList);
        }
    }

    static void ReadExact(Stream s, byte[] buf, int len)
    {
        int off = 0;
        while (off < len)
        {
            int n = s.Read(buf, off, len - off);
            if (n <= 0) throw new EndOfStreamException();
            off += n;
        }
    }

    // ---------- helpers: payload / package.json / launcher ----------

    static string ReadResourceText(string name)
    {
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (s == null) return null;
            using (StreamReader r = new StreamReader(s, Encoding.UTF8)) return r.ReadToEnd();
        }
    }

    static byte[] ReadResourceBytes(string name)
    {
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (s == null) return null;
            MemoryStream ms = new MemoryStream();
            s.CopyTo(ms);
            return ms.ToArray();
        }
    }

    static int WriteResources(string prefix, string destDir, bool required)
    {
        int n = 0;
        Directory.CreateDirectory(destDir);
        foreach (string name in Assembly.GetExecutingAssembly().GetManifestResourceNames())
        {
            if (!name.StartsWith(prefix, StringComparison.Ordinal)) continue;
            string rel = name.Substring(prefix.Length).Replace('/', '\\');
            string outPath = Path.Combine(destDir, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(outPath));
            File.WriteAllBytes(outPath, ReadResourceBytes(name));
            n++;
        }
        if (required && n == 0) throw new InvalidOperationException("설치기에 내장 파일이 없습니다: " + prefix + " (빌드 오류)");
        return n;
    }

    void PatchPackageJson(string path)
    {
        string text = File.ReadAllText(path); // detects/strips BOM
        Regex re = new Regex("\"main\"\\s*:\\s*\"(?:[^\"\\\\]|\\\\.)*\"");
        if (!re.IsMatch(text)) throw new InvalidDataException("package.json에 \"main\" 항목이 없습니다.");
        text = re.Replace(text, "\"main\": \"modloader/main.js\"", 1);
        File.WriteAllText(path, text, new UTF8Encoding(false));
        Log("  package.json main → modloader/main.js");
    }

    // Compile the launcher with the game's own icon when possible (CodeDom -> csc.exe that ships
    // with .NET Framework 4); fall back to the prebuilt launcher embedded in this installer.
    string BuildLauncher(string tmpDir, string icon)
    {
        string outExe = Path.Combine(tmpDir, "Incredibox_steam.exe");
        string source = ReadResourceText(ResPrefix + "launcher/IncrediboxLauncher.cs");
        if (source != null)
        {
            try
            {
                CompilerParameters cp = new CompilerParameters();
                cp.GenerateExecutable = true;
                cp.OutputAssembly = outExe;
                cp.ReferencedAssemblies.Add("System.dll");
                cp.ReferencedAssemblies.Add("System.Windows.Forms.dll");
                cp.CompilerOptions = "/target:winexe /optimize+";
                if (File.Exists(icon)) cp.CompilerOptions += " /win32icon:" + Quote(icon);
                cp.TempFiles = new TempFileCollection(tmpDir, false);
                using (CSharpCodeProvider provider = new CSharpCodeProvider())
                {
                    CompilerResults res = provider.CompileAssemblyFromSource(cp, source);
                    if (!res.Errors.HasErrors && IsLauncher(outExe))
                    {
                        Log("  런처 빌드 완료 (게임 아이콘 적용)");
                        return outExe;
                    }
                    if (res.Errors.Count > 0) Log("  런처 빌드 실패: " + res.Errors[0].ErrorText);
                }
            }
            catch (Exception ex)
            {
                Log("  런처 빌드 실패: " + ex.Message);
            }
        }
        byte[] prebuilt = ReadResourceBytes(ResPrefix + "launcher/Incredibox_steam.exe");
        if (prebuilt == null) throw new InvalidOperationException("내장 런처가 없습니다 (빌드 오류).");
        File.WriteAllBytes(outExe, prebuilt);
        if (!IsLauncher(outExe)) throw new InvalidOperationException("내장 런처가 올바르지 않습니다.");
        Log("  내장 런처 사용 (기본 아이콘)");
        return outExe;
    }

    // ---------- helpers: misc ----------

    static void DeleteDir(string dir)
    {
        if (!Directory.Exists(dir)) return;
        foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
            File.SetAttributes(f, FileAttributes.Normal);
        Directory.Delete(dir, true);
    }

    static string Quote(string s) { return "\"" + s.TrimEnd('\\') + "\""; }

    static string Trim(string s, int max)
    {
        s = s.Replace("\r", "").Replace("\n", " | ");
        return s.Length <= max ? s : s.Substring(0, max) + "…";
    }
}
