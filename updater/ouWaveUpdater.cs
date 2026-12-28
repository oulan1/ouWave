using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace OuWaveUpdater
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            try
            {
                ServicePointManager.SecurityProtocol =
                    SecurityProtocolType.Tls12 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
            }
            catch { }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new UpdaterForm());
        }
    }

    internal sealed class UpdaterForm : Form
    {
        private const string Repo = "oulan1/ouWave";
        private const string ReleasesApi = "https://api.github.com/repos/" + Repo + "/releases/latest";

        private static readonly Color BgColor = Color.FromArgb(15, 15, 19);
        private static readonly Color CardColor = Color.FromArgb(24, 24, 31);
        private static readonly Color BorderColor = Color.FromArgb(46, 46, 58);
        private static readonly Color TextPrimary = Color.FromArgb(245, 245, 247);
        private static readonly Color TextSecondary = Color.FromArgb(161, 161, 181);
        private static readonly Color Purple1 = Color.FromArgb(168, 85, 247);
        private static readonly Color Purple2 = Color.FromArgb(109, 40, 217);
        private static readonly Color GreenOk = Color.FromArgb(34, 197, 94);
        private static readonly Color RedErr = Color.FromArgb(239, 68, 68);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        private const int SW_RESTORE = 9;

        private readonly Label lblVersionInfo;
        private readonly TextBox txtFolder;
        private readonly Button btnBrowse;
        private readonly Button btnOpenFolder;
        private readonly Button btnUpdate;
        private readonly ProgressBar progressBar;
        private readonly Label lblStatus;
        private readonly Button btnOpenExt;
        private readonly Button btnCopyExt;
        private readonly Label lblGuide;

        private string latestTag = null;
        private string zipUrl = null;
        private bool isNewInstall = false;
        private bool busy = false;

        public UpdaterForm()
        {
            Text = "ouWave — Обновление в 1 клик";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            ClientSize = new Size(492, 404);
            BackColor = BgColor;
            ForeColor = TextPrimary;
            Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);

            try
            {
                Icon exeIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (exeIcon != null) Icon = exeIcon;
            }
            catch { }

            // Header
            PictureBox pic = new PictureBox();
            pic.Location = new Point(22, 18);
            pic.Size = new Size(42, 42);
            pic.SizeMode = PictureBoxSizeMode.StretchImage;
            if (Icon != null) pic.Image = Icon.ToBitmap();
            Controls.Add(pic);

            Label lblTitle = new Label();
            lblTitle.Text = "ouWave Updater";
            lblTitle.Font = new Font("Segoe UI", 16f, FontStyle.Bold);
            lblTitle.ForeColor = TextPrimary;
            lblTitle.Location = new Point(74, 15);
            lblTitle.AutoSize = true;
            Controls.Add(lblTitle);

            lblVersionInfo = new Label();
            lblVersionInfo.Text = "Проверяю последний релиз на GitHub…";
            lblVersionInfo.Font = new Font("Segoe UI", 9.2f, FontStyle.Regular);
            lblVersionInfo.ForeColor = TextSecondary;
            lblVersionInfo.Location = new Point(76, 44);
            lblVersionInfo.Size = new Size(390, 20);
            Controls.Add(lblVersionInfo);

            // Folder Card
            Panel folderCard = CreateCard(22, 78, 448, 86);
            Label lblFolder = new Label();
            lblFolder.Text = "Папка расширения (где лежит manifest.json):";
            lblFolder.Font = new Font("Segoe UI", 9f, FontStyle.Bold);
            lblFolder.ForeColor = TextPrimary;
            lblFolder.Location = new Point(14, 12);
            lblFolder.AutoSize = true;
            folderCard.Controls.Add(lblFolder);

            txtFolder = new TextBox();
            txtFolder.Location = new Point(14, 38);
            txtFolder.Size = new Size(276, 26);
            txtFolder.BackColor = Color.FromArgb(34, 34, 44);
            txtFolder.ForeColor = TextPrimary;
            txtFolder.BorderStyle = BorderStyle.FixedSingle;
            txtFolder.ReadOnly = true;
            folderCard.Controls.Add(txtFolder);

            btnBrowse = CreateSecondaryButton("Обзор…", 298, 36, 70, 28);
            btnBrowse.Click += BtnBrowse_Click;
            folderCard.Controls.Add(btnBrowse);

            btnOpenFolder = CreateSecondaryButton("Папка", 374, 36, 60, 28);
            btnOpenFolder.Click += BtnOpenFolder_Click;
            folderCard.Controls.Add(btnOpenFolder);

            Controls.Add(folderCard);

            // Main Action Card
            Panel actionCard = CreateCard(22, 178, 448, 126);

            btnUpdate = new Button();
            btnUpdate.Text = "Загружаю информацию…";
            btnUpdate.Location = new Point(14, 14);
            btnUpdate.Size = new Size(420, 44);
            btnUpdate.FlatStyle = FlatStyle.Flat;
            btnUpdate.FlatAppearance.BorderSize = 0;
            btnUpdate.BackColor = Purple2;
            btnUpdate.ForeColor = Color.White;
            btnUpdate.Font = new Font("Segoe UI", 11f, FontStyle.Bold);
            btnUpdate.Cursor = Cursors.Hand;
            btnUpdate.Enabled = false;
            btnUpdate.Paint += BtnUpdate_Paint;
            btnUpdate.Click += BtnUpdate_Click;
            actionCard.Controls.Add(btnUpdate);

            progressBar = new ProgressBar();
            progressBar.Location = new Point(14, 70);
            progressBar.Size = new Size(420, 12);
            progressBar.Minimum = 0;
            progressBar.Maximum = 100;
            progressBar.Style = ProgressBarStyle.Continuous;
            actionCard.Controls.Add(progressBar);

            lblStatus = new Label();
            lblStatus.Text = "Готов к обновлению.";
            lblStatus.ForeColor = TextSecondary;
            lblStatus.Location = new Point(14, 92);
            lblStatus.Size = new Size(420, 24);
            actionCard.Controls.Add(lblStatus);

            Controls.Add(actionCard);

            // Guide + Extensions actions
            lblGuide = new Label();
            lblGuide.Text =
                "1. Нажмите кнопку выше — архив скачается и распакуется сам.\r\n" +
                "2. Откройте chrome://extensions и нажмите ↻ на карточке ouWave.\r\n" +
                "3. Вернитесь на вкладку SoundCloud и нажмите F5.";
            lblGuide.ForeColor = TextSecondary;
            lblGuide.Font = new Font("Segoe UI", 8.8f, FontStyle.Regular);
            lblGuide.Location = new Point(24, 314);
            lblGuide.Size = new Size(444, 48);
            Controls.Add(lblGuide);

            btnOpenExt = CreateSecondaryButton("Открыть chrome://extensions", 22, 362, 238, 30);
            btnOpenExt.Click += BtnOpenExt_Click;
            Controls.Add(btnOpenExt);

            btnCopyExt = CreateSecondaryButton("Копировать chrome://extensions", 268, 362, 202, 30);
            btnCopyExt.Click += BtnCopyExt_Click;
            Controls.Add(btnCopyExt);

            DetectInitialFolder();
            Shown += delegate { BeginCheckRelease(); };
        }

        private Panel CreateCard(int x, int y, int w, int h)
        {
            Panel p = new Panel();
            p.Location = new Point(x, y);
            p.Size = new Size(w, h);
            p.BackColor = CardColor;
            p.Paint += delegate(object s, PaintEventArgs e)
            {
                using (Pen pen = new Pen(BorderColor, 1))
                {
                    e.Graphics.DrawRectangle(pen, 0, 0, p.Width - 1, p.Height - 1);
                }
            };
            return p;
        }

        private Button CreateSecondaryButton(string text, int x, int y, int w, int h)
        {
            Button b = new Button();
            b.Text = text;
            b.Location = new Point(x, y);
            b.Size = new Size(w, h);
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderColor = BorderColor;
            b.BackColor = Color.FromArgb(34, 34, 44);
            b.ForeColor = TextPrimary;
            b.Font = new Font("Segoe UI", 8.8f, FontStyle.Regular);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private void BtnUpdate_Paint(object sender, PaintEventArgs e)
        {
            Button btn = (Button)sender;
            Rectangle rect = new Rectangle(0, 0, btn.Width, btn.Height);
            Color c1 = btn.Enabled ? Purple1 : Color.FromArgb(72, 60, 92);
            Color c2 = btn.Enabled ? Purple2 : Color.FromArgb(52, 44, 68);
            using (LinearGradientBrush brush = new LinearGradientBrush(rect, c1, c2, 15f))
            {
                e.Graphics.FillRectangle(brush, rect);
            }
            TextRenderer.DrawText(
                e.Graphics,
                btn.Text,
                btn.Font,
                rect,
                btn.Enabled ? Color.White : Color.FromArgb(190, 190, 205),
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter
            );
        }

        private static bool IsOuWaveFolder(string dir)
        {
            try
            {
                string manifest = Path.Combine(dir, "manifest.json");
                if (!File.Exists(manifest)) return false;
                string raw = File.ReadAllText(manifest, Encoding.UTF8);
                return raw.IndexOf("ouWave", StringComparison.OrdinalIgnoreCase) >= 0;
            }
            catch
            {
                return false;
            }
        }

        private static string ReadLocalVersion(string dir)
        {
            try
            {
                string manifest = Path.Combine(dir, "manifest.json");
                if (!File.Exists(manifest)) return null;
                string raw = File.ReadAllText(manifest, Encoding.UTF8);
                Match m = Regex.Match(raw, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                return m.Success ? m.Groups[1].Value : null;
            }
            catch
            {
                return null;
            }
        }

        private void DetectInitialFolder()
        {
            string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);

            string[] candidates = new string[]
            {
                Path.Combine(profile, ".gemini", "antigravity", "scratch", "ouWave", "dist"),
                Path.Combine(profile, "Extensions", "ouWave"),
                Path.Combine(localApp, "ouWave"),
                Path.Combine(desktop, "ouWave", "dist"),
                Path.Combine(desktop, "ouWave"),
                Path.Combine(profile, "Downloads", "ouWave", "dist"),
                Path.Combine(profile, "Downloads", "ouWave"),
                Path.Combine(docs, "ouWave")
            };

            foreach (string c in candidates)
            {
                if (IsOuWaveFolder(c))
                {
                    txtFolder.Text = c;
                    isNewInstall = false;
                    return;
                }
            }

            txtFolder.Text = Path.Combine(localApp, "ouWave");
            isNewInstall = true;
        }

        private void UpdateVersionLabel()
        {
            string localVer = ReadLocalVersion(txtFolder.Text);
            string localPart = string.IsNullOrEmpty(localVer) ? "не установлено" : "v" + localVer;
            string remotePart = string.IsNullOrEmpty(latestTag) ? "—" : latestTag;
            lblVersionInfo.Text = "Сейчас: " + localPart + "   •   На GitHub: " + remotePart;

            if (!busy && !string.IsNullOrEmpty(zipUrl))
            {
                btnUpdate.Enabled = true;
                if (string.IsNullOrEmpty(localVer))
                {
                    btnUpdate.Text = "Установить ouWave " + latestTag;
                }
                else if (string.Equals("v" + localVer, latestTag, StringComparison.OrdinalIgnoreCase))
                {
                    btnUpdate.Text = "Переустановить " + latestTag + " (актуальная)";
                }
                else
                {
                    btnUpdate.Text = "Обновить до " + latestTag;
                }
                btnUpdate.Invalidate();
            }
        }

        private void BeginCheckRelease()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(ReleasesApi);
                    req.UserAgent = "ouWave-Updater";
                    req.Accept = "application/vnd.github+json";
                    req.Timeout = 15000;

                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                    {
                        string json = sr.ReadToEnd();
                        JavaScriptSerializer ser = new JavaScriptSerializer();
                        Dictionary<string, object> root = ser.Deserialize<Dictionary<string, object>>(json);
                        string tag = root.ContainsKey("tag_name") ? Convert.ToString(root["tag_name"]) : null;
                        string foundZip = null;

                        if (root.ContainsKey("assets") && root["assets"] is IEnumerable)
                        {
                            foreach (object item in (IEnumerable)root["assets"])
                            {
                                Dictionary<string, object> a = item as Dictionary<string, object>;
                                if (a == null) continue;
                                string name = a.ContainsKey("name") ? Convert.ToString(a["name"]) : "";
                                if (name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
                                {
                                    foundZip = a.ContainsKey("browser_download_url")
                                        ? Convert.ToString(a["browser_download_url"])
                                        : null;
                                    break;
                                }
                            }
                        }

                        Invoke((MethodInvoker)delegate
                        {
                            latestTag = tag;
                            zipUrl = foundZip;
                            if (string.IsNullOrEmpty(zipUrl))
                            {
                                lblStatus.ForeColor = RedErr;
                                lblStatus.Text = "В релизе не найден .zip архив.";
                            }
                            else
                            {
                                lblStatus.ForeColor = TextSecondary;
                                lblStatus.Text = isNewInstall
                                    ? "Папка будет создана — после установки выберите её в Chrome."
                                    : "Папка найдена автоматически — нажмите кнопку выше.";
                            }
                            UpdateVersionLabel();
                        });
                    }
                }
                catch (Exception ex)
                {
                    Invoke((MethodInvoker)delegate
                    {
                        lblVersionInfo.Text = "Ошибка проверки обновлений.";
                        lblStatus.ForeColor = RedErr;
                        lblStatus.Text = ex.Message;
                    });
                }
            });
        }

        private void BtnBrowse_Click(object sender, EventArgs e)
        {
            if (busy) return;
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "Выберите папку расширения ouWave (куда распаковать файлы с manifest.json)";
                if (Directory.Exists(txtFolder.Text)) dlg.SelectedPath = txtFolder.Text;
                if (dlg.ShowDialog(this) == DialogResult.OK)
                {
                    txtFolder.Text = dlg.SelectedPath;
                    isNewInstall = !IsOuWaveFolder(txtFolder.Text);
                    UpdateVersionLabel();
                }
            }
        }

        private void BtnOpenFolder_Click(object sender, EventArgs e)
        {
            try
            {
                if (!Directory.Exists(txtFolder.Text)) Directory.CreateDirectory(txtFolder.Text);
                Process.Start("explorer.exe", txtFolder.Text);
            }
            catch { }
        }

        private void BtnUpdate_Click(object sender, EventArgs e)
        {
            if (busy || string.IsNullOrEmpty(zipUrl)) return;
            busy = true;
            btnUpdate.Enabled = false;
            btnBrowse.Enabled = false;
            btnUpdate.Text = "Обновляю…";
            btnUpdate.Invalidate();
            progressBar.Value = 5;
            lblStatus.ForeColor = TextSecondary;
            lblStatus.Text = "Скачиваю " + latestTag + "…";

            string targetDir = txtFolder.Text;
            string downloadUrl = zipUrl;
            string tagSnapshot = latestTag ?? "latest";

            ThreadPool.QueueUserWorkItem(delegate
            {
                string tmpZip = Path.Combine(Path.GetTempPath(), "ouWave-" + Guid.NewGuid().ToString("N") + ".zip");
                string tmpExtract = Path.Combine(Path.GetTempPath(), "ouWave-extract-" + Guid.NewGuid().ToString("N"));
                try
                {
                    using (WebClient wc = new WebClient())
                    {
                        wc.Headers.Add("User-Agent", "ouWave-Updater");
                        wc.DownloadProgressChanged += delegate(object s, DownloadProgressChangedEventArgs ev)
                        {
                            int pct = Math.Min(75, Math.Max(5, (int)(ev.ProgressPercentage * 0.7)));
                            Invoke((MethodInvoker)delegate
                            {
                                progressBar.Value = pct;
                                lblStatus.Text = string.Format("Скачиваю {0}… {1}%", tagSnapshot, ev.ProgressPercentage);
                            });
                        };

                        ManualResetEvent done = new ManualResetEvent(false);
                        Exception dlError = null;
                        wc.DownloadFileCompleted += delegate(object s, System.ComponentModel.AsyncCompletedEventArgs ev)
                        {
                            dlError = ev.Error;
                            done.Set();
                        };
                        wc.DownloadFileAsync(new Uri(downloadUrl), tmpZip);
                        done.WaitOne();
                        if (dlError != null) throw dlError;
                    }

                    Invoke((MethodInvoker)delegate
                    {
                        progressBar.Value = 80;
                        lblStatus.Text = "Распаковываю и заменяю файлы…";
                    });

                    Directory.CreateDirectory(tmpExtract);
                    ZipFile.ExtractToDirectory(tmpZip, tmpExtract);

                    Directory.CreateDirectory(targetDir);
                    CopyDirectoryOverwrite(tmpExtract, targetDir);

                    Invoke((MethodInvoker)delegate
                    {
                        progressBar.Value = 100;
                        busy = false;
                        btnBrowse.Enabled = true;
                        lblStatus.ForeColor = GreenOk;
                        lblStatus.Text = "Готово! Обновлено до " + tagSnapshot + ". Нажмите ↻ в chrome://extensions.";
                        isNewInstall = false;
                        try { Clipboard.SetText(targetDir); } catch { }
                        UpdateVersionLabel();
                        OpenBrowserExtensionsPage();
                    });
                }
                catch (Exception ex)
                {
                    Invoke((MethodInvoker)delegate
                    {
                        busy = false;
                        btnBrowse.Enabled = true;
                        btnUpdate.Enabled = true;
                        btnUpdate.Text = "Повторить обновление";
                        btnUpdate.Invalidate();
                        progressBar.Value = 0;
                        lblStatus.ForeColor = RedErr;
                        lblStatus.Text = "Ошибка: " + ex.Message;
                    });
                }
                finally
                {
                    try { if (File.Exists(tmpZip)) File.Delete(tmpZip); } catch { }
                    try { if (Directory.Exists(tmpExtract)) Directory.Delete(tmpExtract, true); } catch { }
                }
            });
        }

        private static void CopyDirectoryOverwrite(string sourceDir, string destDir)
        {
            Directory.CreateDirectory(destDir);
            foreach (string file in Directory.GetFiles(sourceDir))
            {
                string destFile = Path.Combine(destDir, Path.GetFileName(file));
                File.Copy(file, destFile, true);
            }
            foreach (string dir in Directory.GetDirectories(sourceDir))
            {
                string destSub = Path.Combine(destDir, Path.GetFileName(dir));
                CopyDirectoryOverwrite(dir, destSub);
            }
        }

        private void BtnOpenExt_Click(object sender, EventArgs e)
        {
            try { Clipboard.SetText("chrome://extensions"); } catch { }
            bool opened = OpenBrowserExtensionsPage();
            lblStatus.ForeColor = opened ? GreenOk : TextSecondary;
            lblStatus.Text = opened
                ? "chrome://extensions отправлен браузеру (и скопирован — Ctrl+V в новой вкладке)."
                : "Ссылка chrome://extensions скопирована — вставьте в адресную строку (Ctrl+T, Ctrl+V, Enter).";
        }

        private void BtnCopyExt_Click(object sender, EventArgs e)
        {
            try
            {
                Clipboard.SetText("chrome://extensions");
                lblStatus.ForeColor = GreenOk;
                lblStatus.Text = "Скопировано: chrome://extensions — вставьте в адресную строку браузера.";
            }
            catch { }
        }

        private static bool OpenBrowserExtensionsPage()
        {
            string[][] browsers = new string[][]
            {
                new string[] { "chrome", "chrome://extensions" },
                new string[] { "brave", "brave://extensions" },
                new string[] { "msedge", "edge://extensions" },
                new string[] { "opera", "opera://extensions" }
            };

            foreach (string[] b in browsers)
            {
                try
                {
                    Process[] procs = Process.GetProcessesByName(b[0]);
                    if (procs == null || procs.Length == 0) continue;

                    Process target = null;
                    string exePath = null;
                    foreach (Process p in procs)
                    {
                        try
                        {
                            if (p.MainWindowHandle != IntPtr.Zero && target == null) target = p;
                            if (string.IsNullOrEmpty(exePath)) exePath = p.MainModule.FileName;
                        }
                        catch { }
                    }

                    if (!string.IsNullOrEmpty(exePath))
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = exePath,
                            Arguments = b[1],
                            UseShellExecute = false
                        });
                        if (target != null && target.MainWindowHandle != IntPtr.Zero)
                        {
                            try
                            {
                                ShowWindow(target.MainWindowHandle, SW_RESTORE);
                                SetForegroundWindow(target.MainWindowHandle);
                            }
                            catch { }
                        }
                        return true;
                    }
                }
                catch { }
            }

            try
            {
                Process.Start("chrome.exe", "--new-tab chrome://extensions");
                return true;
            }
            catch
            {
                return false;
            }
        }
    }
}
