using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

// ----------------------------------------------------------------------------------------------
// Dark theme
// ----------------------------------------------------------------------------------------------
static class Theme
{
    public static readonly Color Bg = Color.FromArgb(30, 30, 32);
    public static readonly Color Surface = Color.FromArgb(43, 43, 46);
    public static readonly Color Sunken = Color.FromArgb(22, 22, 24);
    public static readonly Color Border = Color.FromArgb(70, 70, 76);
    public static readonly Color Text = Color.FromArgb(232, 232, 236);
    public static readonly Color Muted = Color.FromArgb(150, 150, 158);
    public static readonly Color Accent = Color.FromArgb(56, 132, 244);
    public static readonly Color AccentHover = Color.FromArgb(82, 150, 250);
    public static readonly Color ButtonHover = Color.FromArgb(58, 58, 63);

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
    [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)] static extern int SetWindowTheme(IntPtr hwnd, string app, string idList);

    // Dark title bar (Windows 10 20H1+ uses attribute 20, older builds 19).
    public static void DarkTitleBar(IntPtr hwnd)
    {
        int on = 1;
        try { if (DwmSetWindowAttribute(hwnd, 20, ref on, 4) != 0) DwmSetWindowAttribute(hwnd, 19, ref on, 4); }
        catch { }
    }

    // Dark scrollbars on multiline text boxes.
    public static void DarkScrollbars(Control c)
    {
        try { SetWindowTheme(c.Handle, "DarkMode_Explorer", null); } catch { }
    }

    public static void StyleButton(Button b, bool primary)
    {
        b.FlatStyle = FlatStyle.Flat;
        b.UseVisualStyleBackColor = false;
        b.BackColor = primary ? Accent : Surface;
        b.ForeColor = primary ? Color.White : Text;
        b.FlatAppearance.BorderColor = primary ? Accent : Border;
        b.FlatAppearance.MouseOverBackColor = primary ? AccentHover : ButtonHover;
        b.FlatAppearance.MouseDownBackColor = primary ? Accent : Border;
        b.Cursor = Cursors.Hand;
    }
}

// Flat progress bar (the native one cannot be recoloured). Value -1 = marquee.
class DarkProgress : Control
{
    int value;
    int marqueePos;
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();

    public DarkProgress()
    {
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer |
                 ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
        timer.Interval = 30;
        timer.Tick += delegate { marqueePos = (marqueePos + 6) % Math.Max(1, Width + Width / 3); Invalidate(); };
    }

    public int Value
    {
        get { return value; }
        set
        {
            this.value = value;
            if (value < 0) { if (!timer.Enabled) { marqueePos = 0; timer.Start(); } }
            else timer.Stop();
            Invalidate();
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        Rectangle r = ClientRectangle;
        using (SolidBrush bg = new SolidBrush(Theme.Sunken)) g.FillRectangle(bg, r);
        using (SolidBrush fill = new SolidBrush(Theme.Accent))
        {
            if (value < 0)
            {
                int w = Math.Max(20, r.Width / 3);
                g.FillRectangle(fill, new Rectangle(marqueePos - w, 0, w, r.Height));
            }
            else if (value > 0)
            {
                g.FillRectangle(fill, new Rectangle(0, 0, r.Width * Math.Min(100, value) / 100, r.Height));
            }
        }
        using (Pen border = new Pen(Theme.Border)) g.DrawRectangle(border, 0, 0, r.Width - 1, r.Height - 1);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) timer.Dispose();
        base.Dispose(disposing);
    }
}

// ----------------------------------------------------------------------------------------------
// Window
// ----------------------------------------------------------------------------------------------
class MainForm : Form
{
    TextBox gameDirBox, logBox;
    Label statusLabel;
    CheckBox launcherCheck;
    Button browseBtn, installBtn, uninstallBtn, modsBtn;
    DarkProgress progress;
    bool busy;

    public MainForm()
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Malgun Gothic", 9F);
        BackColor = Theme.Bg;
        ForeColor = Theme.Text;
        Text = "Incredibox ModLoader 설치기";
        ClientSize = new Size(620, 500);
        MinimumSize = new Size(560, 420);
        StartPosition = FormStartPosition.CenterScreen;

        TableLayoutPanel root = new TableLayoutPanel();
        root.Dock = DockStyle.Fill;
        root.Padding = new Padding(12);
        root.ColumnCount = 1;
        root.RowCount = 7;
        for (int i = 0; i < 6; i++) root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        root.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));

        Label title = new Label();
        title.AutoSize = true;
        title.Font = new Font(Font.FontFamily, 13F, FontStyle.Bold);
        title.Text = "Incredibox ModLoader v" + (Installer.EmbeddedLoaderVersion() ?? "?");
        title.Margin = new Padding(0, 0, 0, 2);
        root.Controls.Add(title);

        Label sub = new Label();
        sub.AutoSize = true;
        sub.ForeColor = Theme.Muted;
        sub.Text = "Steam판 Incredibox에 모드 로더를 설치합니다. 게임을 닫은 상태에서 [설치]를 누르세요.";
        sub.Margin = new Padding(0, 0, 0, 10);
        root.Controls.Add(sub);

        TableLayoutPanel row = new TableLayoutPanel();
        row.AutoSize = true;
        row.Dock = DockStyle.Fill;
        row.ColumnCount = 3;
        row.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
        row.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        row.Margin = new Padding(0);
        Label gl = new Label();
        gl.Text = "게임 폴더";
        gl.AutoSize = true;
        gl.Anchor = AnchorStyles.Left;
        gameDirBox = new TextBox();
        gameDirBox.ReadOnly = true;
        gameDirBox.Dock = DockStyle.Fill;
        gameDirBox.BorderStyle = BorderStyle.FixedSingle;
        gameDirBox.BackColor = Theme.Surface;
        gameDirBox.ForeColor = Theme.Text;
        gameDirBox.Anchor = AnchorStyles.Left | AnchorStyles.Right;
        browseBtn = MakeButton("찾아보기...", delegate { Browse(); });
        row.Controls.Add(gl, 0, 0);
        row.Controls.Add(gameDirBox, 1, 0);
        row.Controls.Add(browseBtn, 2, 0);
        root.Controls.Add(row);

        statusLabel = new Label();
        statusLabel.AutoSize = true;
        statusLabel.Margin = new Padding(3, 8, 3, 8);
        root.Controls.Add(statusLabel);

        launcherCheck = new CheckBox();
        launcherCheck.AutoSize = true;
        launcherCheck.Checked = true;
        launcherCheck.FlatStyle = FlatStyle.Flat;
        launcherCheck.FlatAppearance.BorderColor = Theme.Border;
        launcherCheck.FlatAppearance.CheckedBackColor = Theme.Accent;
        launcherCheck.BackColor = Theme.Bg;
        launcherCheck.ForeColor = Theme.Text;
        launcherCheck.Text = "Steam ▶ 플레이로 모드 로더 실행 (런처 설치, 권장 — Shift 누르고 실행하면 원본 게임)";
        root.Controls.Add(launcherCheck);

        FlowLayoutPanel buttons = new FlowLayoutPanel();
        buttons.AutoSize = true;
        buttons.Dock = DockStyle.Fill;
        buttons.Margin = new Padding(0, 6, 0, 6);
        installBtn = MakeButton("설치 / 업데이트", delegate { Run(true); });
        installBtn.Font = new Font(Font, FontStyle.Bold);
        Theme.StyleButton(installBtn, true);
        uninstallBtn = MakeButton("제거 (원본 복원)", delegate { Run(false); });
        modsBtn = MakeButton("Mods 폴더 열기", delegate { OpenMods(); });
        buttons.Controls.Add(installBtn);
        buttons.Controls.Add(uninstallBtn);
        buttons.Controls.Add(modsBtn);
        root.Controls.Add(buttons);

        TableLayoutPanel bottom = new TableLayoutPanel();
        bottom.Dock = DockStyle.Fill;
        bottom.ColumnCount = 1;
        bottom.RowCount = 2;
        bottom.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        bottom.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
        bottom.Margin = new Padding(0);
        progress = new DarkProgress();
        progress.Dock = DockStyle.Fill;
        progress.Height = 8;
        progress.Margin = new Padding(0, 0, 0, 6);
        logBox = new TextBox();
        logBox.Multiline = true;
        logBox.ReadOnly = true;
        logBox.ScrollBars = ScrollBars.Vertical;
        logBox.Dock = DockStyle.Fill;
        logBox.BorderStyle = BorderStyle.FixedSingle;
        logBox.BackColor = Theme.Sunken;
        logBox.ForeColor = Theme.Text;
        logBox.Font = new Font("Consolas", 9F);
        logBox.HandleCreated += delegate { Theme.DarkScrollbars(logBox); };
        bottom.Controls.Add(progress, 0, 0);
        bottom.Controls.Add(logBox, 0, 1);
        root.Controls.Add(bottom);

        Controls.Add(root);
        ResumeLayout(false);
        PerformLayout();

        string found = Installer.FindGameDir();
        if (found != null) gameDirBox.Text = found;
        RefreshStatus();
        ActiveControl = installBtn;
        if (found == null) AppendLog("Steam 라이브러리에서 Incredibox를 찾지 못했습니다. [찾아보기...]로 게임 폴더를 선택하세요.");
    }

    Button MakeButton(string text, EventHandler onClick)
    {
        Button b = new Button();
        b.Text = text;
        b.AutoSize = true;
        b.Padding = new Padding(8, 3, 8, 3);
        b.Click += onClick;
        Theme.StyleButton(b, false);
        return b;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Theme.DarkTitleBar(Handle);
    }

    void Browse()
    {
        using (FolderBrowserDialog d = new FolderBrowserDialog())
        {
            d.Description = "Incredibox 설치 폴더를 선택하세요 (Incredibox_steam.exe가 있는 폴더).\n" +
                            "Steam 라이브러리 → Incredibox → 관리 → 로컬 파일 보기로 찾을 수 있습니다.";
            d.ShowNewFolderButton = false;
            if (gameDirBox.Text.Length > 0) d.SelectedPath = gameDirBox.Text;
            if (d.ShowDialog(this) != DialogResult.OK) return;
            if (!Installer.IsGameDir(d.SelectedPath))
            {
                MessageBox.Show(this, "이 폴더에 Incredibox_steam.exe가 없습니다.\n" + d.SelectedPath, Text,
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            gameDirBox.Text = d.SelectedPath;
            RefreshStatus();
        }
    }

    void RefreshStatus()
    {
        bool ok = Installer.IsGameDir(gameDirBox.Text);
        statusLabel.Text = ok ? Installer.DescribeStatus(gameDirBox.Text) : "게임 폴더를 선택하세요.";
        installBtn.Enabled = ok && !busy;
        uninstallBtn.Enabled = ok && !busy && Installer.IsLauncher(Path.Combine(gameDirBox.Text, "Incredibox_steam.exe"));
        modsBtn.Enabled = ok && Directory.Exists(Path.Combine(gameDirBox.Text, @"Modded\Mods"));
        browseBtn.Enabled = !busy;
        launcherCheck.Enabled = !busy;
    }

    void OpenMods()
    {
        string mods = Path.Combine(gameDirBox.Text, @"Modded\Mods");
        if (Directory.Exists(mods)) Process.Start("explorer.exe", "\"" + mods + "\"");
    }

    void Run(bool install)
    {
        if (busy) return;
        string gameDir = gameDirBox.Text;
        bool launcher = launcherCheck.Checked;
        if (!install && MessageBox.Show(this,
                "Incredibox_steam.exe를 원본으로 되돌립니다.\nModded 폴더(모드와 APK 저장 데이터)는 그대로 남습니다.\n계속할까요?",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;

        busy = true;
        RefreshStatus();
        logBox.Clear();
        SetProgress(0);

        Installer inst = new Installer();
        inst.Log = delegate(string s) { BeginInvoke(new Action<string>(AppendLog), s); };
        inst.Progress = delegate(int p) { BeginInvoke(new Action<int>(SetProgress), p); };

        Thread t = new Thread(delegate()
        {
            Exception error = null;
            try
            {
                if (install) inst.Install(gameDir, null, launcher);
                else inst.Uninstall(gameDir);
            }
            catch (Exception ex) { error = ex; }
            BeginInvoke(new Action(delegate { Finish(install, error); }));
        });
        t.IsBackground = true;
        t.Start();
    }

    void Finish(bool install, Exception error)
    {
        busy = false;
        RefreshStatus();
        if (error != null)
        {
            SetProgress(0);
            string msg = error.Message;
            if (error is UnauthorizedAccessException)
                msg += "\n\n게임 폴더에 쓸 권한이 없습니다. 설치기를 마우스 오른쪽 버튼 → '관리자 권한으로 실행'으로 다시 실행해 보세요.";
            AppendLog("오류: " + msg);
            MessageBox.Show(this, msg, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        SetProgress(100);
        if (install)
            MessageBox.Show(this,
                "설치 완료!\n\nSteam에서 Incredibox를 ▶ 플레이하세요.\n왼쪽 아래에 ModLoader 배지가 보이면 성공입니다 (F10 = 모드 목록).",
                Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    void SetProgress(int p)
    {
        progress.Value = p < 0 ? -1 : Math.Max(0, Math.Min(100, p));
    }

    void AppendLog(string s)
    {
        logBox.AppendText(s.Replace("\n", "\r\n") + "\r\n");
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (busy && e.CloseReason == CloseReason.UserClosing)
        {
            MessageBox.Show(this, "설치가 끝날 때까지 기다려 주세요.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
            e.Cancel = true;
            return;
        }
        base.OnFormClosing(e);
    }
}
