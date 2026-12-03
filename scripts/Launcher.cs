using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

class Launcher : ApplicationContext {
    const string Url = "http://127.0.0.1:3210";
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    readonly HttpClient client = new HttpClient { Timeout = TimeSpan.FromSeconds(60) };
    readonly NotifyIcon tray = new NotifyIcon();
    readonly Timer timer = new Timer { Interval = 60000 };
    readonly System.Collections.Generic.HashSet<int> seen = new System.Collections.Generic.HashSet<int>();
    Process server;
    bool checking;

    public Launcher(bool hidden) {
        tray.Icon = System.Drawing.SystemIcons.Information;
        tray.Text = "Оценки МФТИ";
        tray.Visible = true;
        tray.DoubleClick += (s, e) => Open();
        tray.BalloonTipClicked += (s, e) => Open();
        var menu = new ContextMenuStrip();
        menu.Items.Add("Открыть", null, (s, e) => Open());
        menu.Items.Add("Выход", null, (s, e) => ExitThread());
        tray.ContextMenuStrip = menu;
        timer.Tick += async (s, e) => await Check();
        Start(hidden);
    }

    void Open() { Process.Start(Url); }
    async void Start(bool hidden) {
        try {
            string nodePath = Path.Combine(root, "node-path.txt");
            string node = File.Exists(nodePath) ? File.ReadAllText(nodePath).Trim() : "node.exe";
            var info = new ProcessStartInfo(node) {
                Arguments = "\"" + Path.Combine(root, "scripts", "server.cjs") + "\"",
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true
            };
            server = Process.Start(info);
            bool ready = false;
            for (int attempt = 0; attempt < 90; attempt++) {
                if (server.HasExited) throw new Exception("Сервер завершился. См. data\\server.log");
                try {
                    using (var response = await client.GetAsync(Url + "/api/health")) ready = response.IsSuccessStatusCode;
                } catch (HttpRequestException) { }
                if (ready) break;
                await Task.Delay(1000);
            }
            if (!ready) throw new Exception("Не удалось запустить приложение. См. data\\server.log");
            if (!hidden) Open();
            timer.Start();
            await Check();
        } catch (Exception error) {
            MessageBox.Show(error.Message, "Оценки МФТИ");
            ExitThread();
        }
    }

    async Task Check() {
        if (checking) return;
        checking = true;
        try {
            var data = new JavaScriptSerializer { MaxJsonLength = 10000000 }
                .DeserializeObject(await client.GetStringAsync(Url + "/api/grades"))
                as System.Collections.Generic.Dictionary<string, object>;
            var pending = data["pendingChanges"] as object[];
            var messages = new System.Collections.Generic.List<string>();
            foreach (var item in pending ?? new object[0]) {
                var change = (System.Collections.Generic.Dictionary<string, object>)item;
                int id = Convert.ToInt32(change["id"]);
                if (seen.Add(id)) messages.Add(Convert.ToString(change["message"]));
            }
            if (messages.Count > 0) {
                string text = String.Join("\n", messages);
                tray.ShowBalloonTip(10000, "Изменились оценки", text.Length > 240 ? text.Substring(0, 237) + "…" : text, ToolTipIcon.Info);
            }
        } catch (Exception error) {
            Directory.CreateDirectory(Path.Combine(root, "data"));
            File.AppendAllText(Path.Combine(root, "data", "launcher.log"), DateTime.Now + " " + error.Message + Environment.NewLine);
        } finally { checking = false; }
    }

    protected override void ExitThreadCore() {
        timer.Stop();
        tray.Dispose();
        client.Dispose();
        if (server != null && !server.HasExited) {
            try { server.Kill(); server.WaitForExit(); } catch (InvalidOperationException) { }
        }
        base.ExitThreadCore();
    }

    [STAThread] static void Main(string[] args) {
        bool created;
        using (var mutex = new System.Threading.Mutex(true, "Local\\MiptGradesApplication", out created)) {
            if (!created) { Process.Start(Url); return; }
            Application.EnableVisualStyles();
            Application.Run(new Launcher(args.Contains("--tray")));
        }
    }
}
