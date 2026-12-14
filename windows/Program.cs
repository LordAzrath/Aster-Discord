using System.Diagnostics;
using System.Drawing;
using System.Text.Json;
using System.Windows.Forms;

namespace Aster.Companion;

internal static class Program
{
    [STAThread] private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new CompanionForm(Environment.GetCommandLineArgs().Skip(1).FirstOrDefault()));
    }
}

internal sealed record PendingAction(string Id,string Type,string Title,string Target,string Preview,string MessageId);

internal sealed class CompanionForm : Form
{
    private readonly string root=AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
    private readonly TextBox output=new(){Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Fill,BackColor=Color.FromArgb(17,23,34),ForeColor=Color.Gainsboro,Font=new Font("Consolas",9)};
    private readonly ComboBox activityMode=new(){DropDownStyle=ComboBoxStyle.DropDownList,Width=135,Margin=new Padding(5)};
    private readonly TextBox chatInput=new(){Width=360,Height=30,PlaceholderText="Message Aster privately…",Margin=new Padding(5)};
    private readonly ComboBox chatSessionSelect=new(){DropDownStyle=ComboBoxStyle.DropDownList,Width=250,Margin=new Padding(5)};
    private readonly Label chatStatusLabel=new(){AutoSize=true,Text="AI status not checked",Margin=new Padding(8)};
    private bool chatReady;
    private bool chatSending;
    private string activeChatMessageId="";
    private readonly Label chatActivityLabel=new(){AutoSize=true,Text="Idle",Margin=new Padding(8)};
    private readonly Button chatStopButton=new(){Text="■ Stop",AutoSize=true,Enabled=false,Visible=false,Margin=new Padding(5)};
    private readonly Button chatBottomButton=new(){Text="↓ Latest",AutoSize=true,Visible=false,Margin=new Padding(5)};
    private readonly System.Windows.Forms.Timer chatScrollTimer=new(){Interval=250};
    private readonly List<(string Id,string Title,string Preview)> chatSessionRecords=new();
    private string currentChatSessionId="windows-companion";
    private bool loadingChatSessions;
    private readonly ListView actions=new(){View=View.Details,FullRowSelect=true,GridLines=true,Dock=DockStyle.Top,Height=170,BackColor=Color.FromArgb(17,23,34),ForeColor=Color.Gainsboro};
    private readonly List<PendingAction> pending=new();
    private readonly HashSet<string> knownActionIds=new(StringComparer.OrdinalIgnoreCase);
    private readonly NotifyIcon trayIcon=new(){Icon=SystemIcons.Application,Text="Aster Companion",Visible=true};
    private readonly System.Windows.Forms.Timer pollTimer=new(){Interval=60_000};
    private readonly CheckBox keepInTray=new(){Text="Keep running in tray when window closes",AutoSize=true,Checked=false,ForeColor=Color.Gainsboro,BackColor=Color.Transparent,Margin=new Padding(8,12,8,4)};
    private readonly CheckBox notifyNewActions=new(){Text="Notify about new proposals",AutoSize=true,Checked=true,ForeColor=Color.Gainsboro,BackColor=Color.Transparent,Margin=new Padding(8,12,8,4)};
    private bool actionsConnected;
    private bool isRefreshing;
    private bool exiting;
    private bool trayCloseNoticeShown;
    private readonly TabControl navigation = new() { Dock = DockStyle.Fill };
    private readonly TextBox chatTranscript = new() { Multiline = true, ReadOnly = true, Dock = DockStyle.Fill, ScrollBars = ScrollBars.Vertical };
    private readonly ComboBox themeSelect = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 190 };
    private readonly ComboBox modeSelect = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 190 };
    private readonly ComboBox densitySelect = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 190 };
    private readonly ComboBox defaultTabSelect = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 190 };
    private readonly Label deviceSummary = new() { AutoSize = false, Dock = DockStyle.Top, Height = 180, Padding = new Padding(14) };
    private readonly ListBox taskItems = new() { Width = 920, Height = 210, IntegralHeight = false };
    private readonly ListBox codeItems = new() { Width = 920, Height = 150, IntegralHeight = false };
    private readonly TextBox codeName = new() { Width = 420, PlaceholderText = "File name (e.g. notes.txt)" };
    private readonly TextBox codeEditor = new() { Multiline = true, ScrollBars = ScrollBars.Both, WordWrap = false, Width = 920, Height = 300, Font = new Font("Consolas", 10) };
    private readonly TextBox taskTitle = new() { Width = 420, PlaceholderText = "Task title" };
    private readonly TextBox taskGoal = new() { Multiline = true, ScrollBars = ScrollBars.Vertical, Width = 920, Height = 90, PlaceholderText = "Describe the work Aster should do…" };
    private readonly List<(string Id,string Label,string Details)> taskRecords = new();
    private readonly TextBox taskDetails = new() { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Width = 920, Height = 120 };
    private readonly List<(string Name,string Label,bool CanRun,string RunDisabledReason)> codeRecords = new();
    private readonly ListBox deliveryItems = new() { Width = 920, Height = 150, IntegralHeight = false };
    private readonly List<(string Id,string Label,string Status,string Mode)> deliveryRecords = new();
    private readonly TextBox deliveryChannel = new() { Width = 420, PlaceholderText = "Discord channel ID" };
    private readonly TextBox deliveryMessage = new() { Multiline = true, ScrollBars = ScrollBars.Vertical, Width = 920, Height = 70, PlaceholderText = "Message text (or use one Code file attachment)" };
    private readonly TextBox deliveryFile = new() { Width = 420, PlaceholderText = "Optional Code workspace file name" };
    private readonly TextBox deliverySchedule = new() { Width = 420, PlaceholderText = "Optional ISO-8601 schedule with timezone" };
    private readonly CheckBox deliveryOpener = new() { Text = "One-shot opener", AutoSize = true };
    private readonly CheckBox deliveryRestartOpener = new() { Text = "Arm for next Aster restart", AutoSize = true };
    private readonly string preferencesPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Aster", "companion-settings.json");
    private Dictionary<string,string> preferences = LoadPreferences();
    private readonly string? startupTab;

    public CompanionForm(string? requestedTab = null)
    {
        startupTab = requestedTab?.Trim();
        currentChatSessionId=Preference("chatSession","windows-companion");
        if(!System.Text.RegularExpressions.Regex.IsMatch(currentChatSessionId,"^[A-Za-z0-9_-]{1,80}$"))currentChatSessionId="windows-companion";
        Text = "Aster Companion";
        MinimumSize = new Size(820, 600);
        Size = new Size(1120, 780);
        BackColor = Color.FromArgb(11,16,26);
        ForeColor = Color.White;
        StartPosition = FormStartPosition.CenterScreen;

        var header = new Label {
            Text = "✦  ASTER  /  WINDOWS COMPANION",
            Dock = DockStyle.Top,
            Height = 62,
            TextAlign = ContentAlignment.MiddleLeft,
            Padding = new Padding(22,0,0,0),
            Font = new Font("Segoe UI Semibold", 16),
            ForeColor = Color.White,
            BackColor = Color.FromArgb(22,31,47)
        };

        BuildHomeTab();
        BuildChatTab();
        BuildActivityTab();
        BuildToolsTab();
        BuildDevicesTab();
        BuildWorkTab();
        BuildCodeTab();
        BuildSettingsTab();
        Controls.Add(navigation);
        navigation.SelectedIndexChanged += (_,_) => UpdateChatBottomButton();
        chatScrollTimer.Tick += (_,_) => UpdateChatBottomButton();
        chatScrollTimer.Start();
        Controls.Add(header);

        var trayMenu = new ContextMenuStrip();
        trayMenu.Items.Add("Open Aster Companion",null,(_,_)=>ShowFromTray());
        trayMenu.Items.Add("Refresh pending actions",null,async(_,_)=>await RefreshActions());
        trayMenu.Items.Add(new ToolStripSeparator());
        trayMenu.Items.Add("Exit Aster Companion",null,(_,_)=>ExitFromTray());
        trayIcon.ContextMenuStrip = trayMenu;
        trayIcon.DoubleClick += (_,_)=>ShowFromTray();
        trayIcon.BalloonTipClicked += (_,_)=>ShowFromTray();
        pollTimer.Tick += async(_,_)=>await RefreshActions(true);
        FormClosing += HandleFormClosing;
        Shown += async(_,_) => {
            ApplySelectedTheme();
            RestoreSelectedTab();
            await Execute("status");
            await RefreshIdentity();
            await RefreshActions();
            await RefreshChatSessions();
            await RefreshChatStatus();
            RefreshDeviceSummary();
        };
        ApplySelectedTheme();
        RestoreSelectedTab();
    }

    private static Dictionary<string,string> LoadPreferences()
    {
        try {
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Aster", "companion-settings.json");
            if (File.Exists(path)) return JsonSerializer.Deserialize<Dictionary<string,string>>(File.ReadAllText(path)) ?? new();
        } catch { }
        return new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    }

    private string Preference(string key, string fallback) =>
        preferences.TryGetValue(key, out var value) && !string.IsNullOrWhiteSpace(value) ? value : fallback;

    private void SavePreferences()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(preferencesPath)!);
        preferences["theme"] = themeSelect.SelectedItem?.ToString() ?? "Minimal";
        preferences["mode"] = modeSelect.SelectedItem?.ToString() ?? "Ash Dark";
        preferences["density"] = densitySelect.SelectedItem?.ToString() ?? "Comfortable";
        preferences["defaultTab"] = defaultTabSelect.SelectedItem?.ToString() ?? "Home";
        preferences["keepInTray"] = keepInTray.Checked.ToString();
        preferences["notifyNewActions"] = notifyNewActions.Checked.ToString();
        File.WriteAllText(preferencesPath, JsonSerializer.Serialize(preferences, new JsonSerializerOptions { WriteIndented = true }));
        ApplySelectedTheme();
        Append("Companion settings saved.");
    }

    private void RestoreSelectedTab()
    {
        var name = !string.IsNullOrWhiteSpace(startupTab) ? startupTab : Preference("defaultTab", "Home");
        var page = navigation.TabPages.Cast<TabPage>().FirstOrDefault(x => x.Text == name);
        if (page != null) navigation.SelectedTab = page;
    }

    private FlowLayoutPanel NewFlowPage(string name)
    {
        var page = new TabPage(name) { Name = name };
        var flow = new FlowLayoutPanel {
            Dock = DockStyle.Fill,
            AutoScroll = true,
            WrapContents = true,
            FlowDirection = FlowDirection.LeftToRight,
            Padding = new Padding(16),
            Margin = new Padding(0)
        };
        page.Controls.Add(flow);
        navigation.TabPages.Add(page);
        return flow;
    }

    private void BuildHomeTab()
    {
        var flow = NewFlowPage("Home");
        var intro = new Label {
            Text = "Your Aster control centre  ·  Run, monitor and manage your local bot.",
            AutoSize = false, Width = 950, Height = 48, TextAlign = ContentAlignment.MiddleLeft,
            Font = new Font("Segoe UI Semibold", 12), Margin = new Padding(8,4,8,12)
        };
        flow.Controls.Add(intro);
        AddButton(flow,"Run",async()=>await Execute("run"));
        AddButton(flow,"Start",async()=>await Execute("start"));
        AddButton(flow,"Stop",async()=>await Execute("stop"));
        AddButton(flow,"Restart",async()=>await Execute("restart"));
        AddButton(flow,"Status",async()=>await Execute("status"));
        AddButton(flow,"Update",async()=>await Execute("update"));
        AddButton(flow,"Update App",async()=>await Execute("app-update"));
        AddButton(flow,"Deploy commands",async()=>await Execute("deploy"));
        AddButton(flow,"Backup",async()=>await Execute("backup"));
        AddButton(flow,"Doctor",async()=>await Execute("doctor"));
        AddButton(flow,"Check",async()=>await Execute("check"));
        AddButton(flow,"Shortcuts",async()=>await Execute("shortcuts"));
        AddButton(flow,"Logs",async()=>await Execute("logs"));
        AddButton(flow,"Dashboard",async()=>await Execute("dashboard"));
        AddButton(flow,"Memory Workspace",async()=>await Execute("memory-workspace"));
        AddButton(flow,"API docs",async()=>await Execute("api-docs"));
        AddButton(flow,"Setup",OpenSetup);
        AddButton(flow,"Open",()=>{OpenPath(root);return Task.CompletedTask;});
        AddButton(flow,"Open Aster folder",()=>{OpenPath(root);return Task.CompletedTask;});
        AddButton(flow,"Open logs folder",()=>{OpenPath(Path.Combine(root,"logs"));return Task.CompletedTask;});
        AddButton(flow,"Pending actions",async()=>await RefreshActions());
        AddButton(flow,"Work",()=>{navigation.SelectedTab=navigation.TabPages["Work"];return Task.CompletedTask;});
        AddButton(flow,"Code",()=>{navigation.SelectedTab=navigation.TabPages["Code"];return Task.CompletedTask;});
    }

    private void BuildChatTab()
    {
        var page = new TabPage("Chat");
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Padding = new Padding(14) };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 78));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 96));
        var header = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true, Padding = new Padding(0,4,0,4) };
        header.Controls.Add(new Label { Text = "Private Aster chat", AutoSize = true, Font = new Font("Segoe UI Semibold",11), Margin = new Padding(5,10,10,5) });
        header.Controls.Add(chatSessionSelect);
        header.Controls.Add(chatStatusLabel);
        header.Controls.Add(chatActivityLabel);
        AddButton(header,"Check AI",RefreshChatStatus);
        AddButton(header,"Refresh chats",async()=>await RefreshChatSessions());
        AddButton(header,"New chat",NewChatSession);
        AddButton(header,"Rename",RenameChatSession);
        AddButton(header,"Delete chat",DeleteChatSession);
        AddButton(header,"Continue in new chat",ForkChatSession);
        chatBottomButton.Click += (_,_) => ScrollChatToBottom();
        header.Controls.Add(chatBottomButton);
        chatSessionSelect.SelectedIndexChanged += async (_,_) => {
            if(loadingChatSessions)return;
            var index=chatSessionSelect.SelectedIndex;
            if(index<0||index>=chatSessionRecords.Count)return;
            preferences["chatDraft:"+currentChatSessionId]=chatInput.Text;
            currentChatSessionId=chatSessionRecords[index].Id;
            SaveChatSessionPreference();
            await LoadChatSession(currentChatSessionId);
            chatInput.Text=Preference("chatDraft:"+currentChatSessionId,"");
        };
        chatTranscript.BackColor = Color.FromArgb(17,23,34);
        chatTranscript.ForeColor = Color.Gainsboro;
        chatTranscript.Font = new Font("Segoe UI", 10);
        chatTranscript.TextChanged += (_,_) => UpdateChatBottomButton();
        chatTranscript.Resize += (_,_) => UpdateChatBottomButton();
        chatTranscript.MouseWheel += (_,_) => UpdateChatBottomButton();
        chatTranscript.MouseUp += (_,_) => UpdateChatBottomButton();
        chatTranscript.KeyUp += (_,_) => UpdateChatBottomButton();
        var composer = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true, Padding = new Padding(0,8,0,0) };
        chatInput.Width = 540;
        composer.Controls.Add(chatInput);
        chatStopButton.Click += async (_,_) => await StopChat();
        composer.Controls.Add(chatStopButton);
        activityMode.Items.Clear();
        activityMode.Items.AddRange(new object[]{"balanced","focused","creative","quiet"});
        activityMode.SelectedItem = "balanced";
        composer.Controls.Add(activityMode);
        AddButton(composer,"Save mode",SaveActivityMode);
        AddButton(composer,"Send",SendChat);
        layout.Controls.Add(header,0,0);
        layout.Controls.Add(chatTranscript,0,1);
        layout.Controls.Add(composer,0,2);
        page.Controls.Add(layout);
        navigation.TabPages.Add(page);
    }

    private void BuildActivityTab()
    {
        var page = new TabPage("Activity");
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Padding = new Padding(12) };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 190));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var actionsBar = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true };
        AddButton(actionsBar,"Connect / Refresh actions",async()=>await RefreshActions());
        AddButton(actionsBar,"Approve selected",()=>ResolveSelected(true));
        AddButton(actionsBar,"Reject selected",()=>ResolveSelected(false));
        actions.Columns.Clear();
        actions.Columns.Add("Type",110);
        actions.Columns.Add("Proposal",180);
        actions.Columns.Add("Target",150);
        actions.Columns.Add("Preview",500);
        actions.Dock = DockStyle.Fill;
        var logHeading = new Label { Text = "Companion operation output", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, Font = new Font("Segoe UI Semibold",10) };
        output.Dock = DockStyle.None;
        layout.Controls.Add(actionsBar,0,0);
        layout.Controls.Add(actions,0,1);
        var logPanel = new Panel { Dock = DockStyle.Fill };
        logPanel.Controls.Add(output);
        logPanel.Controls.Add(logHeading);
        logHeading.Height = 28;
        logHeading.BringToFront();
        output.Top = 28;
        output.Height = Math.Max(100,logPanel.Height-28);
        output.Anchor = AnchorStyles.Top|AnchorStyles.Bottom|AnchorStyles.Left|AnchorStyles.Right;
        logPanel.Resize += (_,_) => { output.Width = logPanel.ClientSize.Width; output.Height = Math.Max(100,logPanel.Height-28); };
        layout.Controls.Add(logPanel,0,2);
        page.Controls.Add(layout);
        navigation.TabPages.Add(page);
    }

    private void BuildToolsTab()
    {
        var flow = NewFlowPage("Tools");
        var search = new TextBox { Width = 360, PlaceholderText = "Search commands and tools…", Margin = new Padding(5,8,12,8) };
        flow.Controls.Add(search);
        var tools = new FlowLayoutPanel { Width = 740, AutoSize = true, WrapContents = true, FlowDirection = FlowDirection.LeftToRight };
        flow.Controls.Add(tools);
        var entries = new (string Label,string Command)[] {
            ("Run","run"),("Start","start"),("Stop","stop"),("Restart","restart"),("Status","status"),
            ("Update","update"),("Update Companion","app-update"),("Deploy commands","deploy"),("Backup","backup"),("Doctor","doctor"),
            ("Check","check"),("Shortcuts","shortcuts"),("Logs","logs"),("Dashboard","dashboard"),
            ("Memory Workspace","memory-workspace"),("API docs","api-docs"),("Memory status","memory-status"),
            ("Verify Memory","memory-verify"),("Optimize Memory","memory-optimize"),("Refresh identity","identity-status"),
            ("Connect / Actions","actions"),("Open terminal","terminal"),("Choose files","files"),
            ("Index folder","index"),("Browse indexed folder","browse-index"),("Clipboard","clipboard"),
            ("Notification inbox","inbox"),("Test tray alert","test-alerts")
        };
        foreach(var entry in entries) AddButton(tools,entry.Label,async()=>await Execute(entry.Command));
        search.TextChanged += (_,_) => {
            foreach(Control control in tools.Controls) control.Visible = string.IsNullOrWhiteSpace(search.Text) || control.Text.Contains(search.Text.Trim(),StringComparison.OrdinalIgnoreCase);
        };
    }

    private void BuildDevicesTab()
    {
        var flow = NewFlowPage("Devices");
        deviceSummary.Width = 740;
        deviceSummary.Font = new Font("Consolas",10);
        deviceSummary.Text = "Loading Windows device and Aster connection details…";
        flow.Controls.Add(deviceSummary);
        AddButton(flow,"Refresh device status",()=>{RefreshDeviceSummary();return Task.CompletedTask;});
        AddButton(flow,"Refresh Aster identity",RefreshIdentity);
        AddButton(flow,"Open Aster folder",()=>{OpenPath(root);return Task.CompletedTask;});
        AddButton(flow,"Open data folder",()=>{OpenPath(Path.Combine(root,"data"));return Task.CompletedTask;});
        AddButton(flow,"Open logs folder",()=>{OpenPath(Path.Combine(root,"logs"));return Task.CompletedTask;});
        AddButton(flow,"Dashboard",async()=>await Execute("dashboard"));
        AddButton(flow,"Memory Workspace",async()=>await Execute("memory-workspace"));
    }

    private void BuildWorkTab()
    {
        var flow = NewFlowPage("Work");
        flow.Controls.Add(new Label { Text = "WORK CENTRE  ·  Tasks, approvals and Discord delivery", AutoSize = true, Font = new Font("Segoe UI Semibold", 14), Margin = new Padding(8,8,8,12) });
        flow.Controls.Add(new Label { Text = "Tasks run through Aster’s background executor. High-impact Discord and Code actions still require explicit owner approval.", AutoSize = true, MaximumSize = new Size(960,0), Margin = new Padding(8,4,8,10) });
        flow.Controls.Add(taskItems);
        taskItems.SelectedIndexChanged += (_,_) => { var i=taskItems.SelectedIndex; if(i>=0&&i<taskRecords.Count) taskDetails.Text=taskRecords[i].Details; };
        flow.Controls.Add(taskDetails);
        var taskButtons = new FlowLayoutPanel { AutoSize = true, WrapContents = true, Width = 940 };
        AddButton(taskButtons,"Refresh tasks",RefreshTasks);
        AddButton(taskButtons,"Resume selected",ResumeSelectedTask);
        flow.Controls.Add(taskButtons);
        flow.Controls.Add(new Label { Text = "Create task", AutoSize = true, Font = new Font("Segoe UI Semibold", 12), Margin = new Padding(8,18,8,5) });
        flow.Controls.Add(taskTitle); flow.Controls.Add(taskGoal);
        AddButton(flow,"Create task",CreateTask);
        var deliveryBar = new FlowLayoutPanel { AutoSize = true, WrapContents = true, Width = 940, Margin = new Padding(5,18,5,5) };
        AddButton(deliveryBar,"Refresh Discord delivery outbox",RefreshDeliveries);
        AddButton(deliveryBar,"Open approvals",async()=>{navigation.SelectedTab=navigation.TabPages["Activity"];await RefreshActions();});
        flow.Controls.Add(deliveryBar);
        flow.Controls.Add(deliveryItems);
        var deliveryControls = new FlowLayoutPanel { AutoSize = true, WrapContents = true, Width = 940 };
        AddButton(deliveryControls,"Approve",()=>DeliveryAction("delivery-approve","false"));
        AddButton(deliveryControls,"Send now",()=>DeliveryAction("delivery-approve","true"));
        AddButton(deliveryControls,"Cancel",()=>DeliveryAction("delivery-cancel",""));
        AddButton(deliveryControls,"Reschedule",()=>DeliveryAction("delivery-reschedule",deliverySchedule.Text.Trim()));
        AddButton(deliveryControls,"Confirm sent",()=>DeliveryAction("delivery-resolve","true"));
        AddButton(deliveryControls,"Confirm not sent",()=>DeliveryAction("delivery-resolve","false"));
        flow.Controls.Add(deliveryControls);
        flow.Controls.Add(new Label { Text = "Create Discord delivery", AutoSize = true, Font = new Font("Segoe UI Semibold", 12), Margin = new Padding(8,16,8,5) });
        flow.Controls.Add(deliveryChannel); flow.Controls.Add(deliveryMessage); flow.Controls.Add(deliveryFile); flow.Controls.Add(deliverySchedule);
        flow.Controls.Add(deliveryOpener); flow.Controls.Add(deliveryRestartOpener);
        AddButton(flow,"Propose delivery (approval required)",CreateDelivery);
        AddButton(flow,"Connect / refresh Companion API",async()=>await RefreshActions());
        _ = RefreshTasks();
    }

    private void BuildCodeTab()
    {
        var flow = NewFlowPage("Code");
        flow.Controls.Add(new Label { Text = "ASTER CODE WORKSPACE", AutoSize = true, Font = new Font("Segoe UI Semibold", 14), Margin = new Padding(8,8,8,10) });
        flow.Controls.Add(new Label { Text = "Files are stored in Aster’s private Code workspace. Create, edit, delete and run operations are proposals; nothing changes or executes until you approve it in Work.", AutoSize = true, MaximumSize = new Size(960,0), Margin = new Padding(8,4,8,10) });
        flow.Controls.Add(codeItems);
        var fileButtons = new FlowLayoutPanel { AutoSize = true, WrapContents = true, Width = 940 };
        AddButton(fileButtons,"Refresh files",RefreshCodeFiles); AddButton(fileButtons,"View selected",LoadSelectedCodeFile);
        AddButton(fileButtons,"Request delete",()=>ProposeCode("delete")); AddButton(fileButtons,"Request run",()=>ProposeCode("run"));
        flow.Controls.Add(fileButtons);
        flow.Controls.Add(new Label { Text = "File editor", AutoSize = true, Font = new Font("Segoe UI Semibold", 12), Margin = new Padding(8,16,8,5) });
        flow.Controls.Add(codeName); flow.Controls.Add(codeEditor);
        var editButtons = new FlowLayoutPanel { AutoSize = true, WrapContents = true, Width = 940 };
        AddButton(editButtons,"Load selected into editor",LoadSelectedCodeFile); AddButton(editButtons,"Request create",()=>ProposeCode("create")); AddButton(editButtons,"Request edit",()=>ProposeCode("edit"));
        flow.Controls.Add(editButtons); _ = RefreshCodeFiles();
    }
    private void BuildSettingsTab()
    {
        var flow = NewFlowPage("Settings");
        flow.Controls.Add(new Label { Text = "Appearance", AutoSize = true, Font = new Font("Segoe UI Semibold",13), Margin = new Padding(8,8,8,2) });
        themeSelect.Items.AddRange(new object[]{"Minimal","Celestial","Fantasy","Aurora","Ember"});
        modeSelect.Items.AddRange(new object[]{"Light","Ash Dark"});
        densitySelect.Items.AddRange(new object[]{"Compact","Comfortable","Spacious"});
        defaultTabSelect.Items.AddRange(new object[]{"Home","Chat","Activity","Tools","Devices","Work","Code","Settings"});
        themeSelect.SelectedItem = Preference("theme","Minimal");
        modeSelect.SelectedItem = Preference("mode","Ash Dark");
        densitySelect.SelectedItem = Preference("density","Comfortable");
        defaultTabSelect.SelectedItem = Preference("defaultTab","Home");
        flow.Controls.Add(Labeled("Visual theme",themeSelect));
        flow.Controls.Add(Labeled("Display mode",modeSelect));
        flow.Controls.Add(Labeled("Display density",densitySelect));
        flow.Controls.Add(Labeled("Default opening tab",defaultTabSelect));
        flow.Controls.Add(new Label { Text = "Windows integration", AutoSize = true, Font = new Font("Segoe UI Semibold",13), Margin = new Padding(8,18,8,2) });
        keepInTray.Checked = bool.TryParse(Preference("keepInTray","false"),out var tray) && tray;
        notifyNewActions.Checked = !bool.TryParse(Preference("notifyNewActions","true"),out var notify) || notify;
        flow.Controls.Add(keepInTray);
        flow.Controls.Add(notifyNewActions);
        AddButton(flow,"Send test notification",()=>{
            trayIcon.ShowBalloonTip(3500,"Aster Companion","Windows notification delivery is working.",ToolTipIcon.Info);
            Append("Test notification sent to the Windows notification area.");return Task.CompletedTask;
        });
        AddButton(flow,"Open Windows notification settings",()=>{Process.Start(new ProcessStartInfo("ms-settings:notifications"){UseShellExecute=true});return Task.CompletedTask;});
        AddButton(flow,"Save settings",()=>{SavePreferences();return Task.CompletedTask;});
        AddButton(flow,"Preview theme",()=>{ApplySelectedTheme();Append("Theme preview applied. Save settings to keep it.");return Task.CompletedTask;});
        AddButton(flow,"Restore defaults",()=>{
            themeSelect.SelectedItem="Minimal";modeSelect.SelectedItem="Ash Dark";densitySelect.SelectedItem="Comfortable";defaultTabSelect.SelectedItem="Home";
            keepInTray.Checked=false;notifyNewActions.Checked=true;SavePreferences();return Task.CompletedTask;
        });
        AddButton(flow,"Check Companion version",()=>{Append("Aster Windows Companion " + (typeof(Program).Assembly.GetName().Version?.ToString() ?? "unknown"));return Task.CompletedTask;});
    }

    private async Task RefreshTasks()
    {
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"tasks");
        if(result.Code!=0){Append("Tasks unavailable: "+result.Error);return;}
        try{using var json=JsonDocument.Parse(result.Output);var list=json.RootElement.TryGetProperty("tasks",out var items)?items:default;taskItems.Items.Clear();taskRecords.Clear();if(list.ValueKind!=JsonValueKind.Array){Append("Aster returned no task list.");return;}foreach(var item in list.EnumerateArray()){string Get(string key)=>item.TryGetProperty(key,out var v)&&v.ValueKind!=JsonValueKind.Null?v.ToString():"";var id=Get("id");var title=Get("title");if(string.IsNullOrWhiteSpace(title))title=Get("name");var state=Get("status");var label=(string.IsNullOrWhiteSpace(title)?"Untitled task":title)+"  ·  "+(string.IsNullOrWhiteSpace(state)?"UNKNOWN":state.ToUpperInvariant());
                var detailLines=new List<string>{"Status: "+state,"Goal: "+Get("goal")};
                if(item.TryGetProperty("steps",out var steps)&&steps.ValueKind==JsonValueKind.Array){foreach(var step in steps.EnumerateArray()){var stepTitle=step.TryGetProperty("title",out var st)?st.ToString():"Step";var stepState=step.TryGetProperty("status",out var ss)?ss.ToString():"pending";detailLines.Add("• "+stepTitle+" — "+stepState);}}
                var summary=Get("resultSummary");if(summary.Length>0)detailLines.Add("Result: "+summary);
                detailLines.Add("Updated: "+Get("updatedAt"));
                taskRecords.Add((id,label,string.Join(Environment.NewLine,detailLines)));taskItems.Items.Add(label);}Append("Loaded "+taskRecords.Count+" Aster task(s).");}catch(Exception ex){Append("Could not read tasks: "+ex.Message);}
    }

    private async Task CreateTask()
    {
        var title=taskTitle.Text.Trim();var goal=taskGoal.Text.Trim();if(title.Length==0||goal.Length==0){Append("Enter both a task title and goal.");return;}
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"task-create",title,goal);
        if(result.Code!=0){Append("Task creation failed: "+result.Error);return;}taskTitle.Clear();taskGoal.Clear();Append("Task submitted to Aster.");await RefreshTasks();
    }

    private async Task ResumeSelectedTask()
    {
        var index=taskItems.SelectedIndex;if(index<0||index>=taskRecords.Count){Append("Select a task first.");return;}var record=taskRecords[index];if(string.IsNullOrWhiteSpace(record.Id)){Append("The selected task has no valid identifier.");return;}
        if(MessageBox.Show("Resume this Aster task? High-impact actions still require owner approval.","Resume task",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"task-resume",record.Id);Append(result.Code==0?"Task resume requested: "+result.Output:"Task resume failed: "+result.Error);await RefreshTasks();
    }

    private async Task RefreshCodeFiles()
    {
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"code-files");if(result.Code!=0){Append("Code workspace unavailable: "+result.Error);return;}
        try{using var json=JsonDocument.Parse(result.Output);var list=json.RootElement.TryGetProperty("files",out var items)?items:default;codeItems.Items.Clear();codeRecords.Clear();if(list.ValueKind!=JsonValueKind.Array){Append("Aster returned no Code file list.");return;}foreach(var item in list.EnumerateArray()){string Get(string key)=>item.TryGetProperty(key,out var v)&&v.ValueKind!=JsonValueKind.Null?v.ToString():"";var name=Get("name");var label=name+"  ·  "+Get("extension")+"  ·  "+Get("size")+" bytes";var canRun=item.TryGetProperty("canRun",out var runValue)&&runValue.ValueKind==JsonValueKind.True;var disabled=Get("runDisabledReason");codeRecords.Add((name,label,canRun,disabled));codeItems.Items.Add(label);}Append("Loaded "+codeRecords.Count+" Code workspace file(s).");}catch(Exception ex){Append("Could not read Code files: "+ex.Message);}
    }

    private async Task LoadSelectedCodeFile()
    {
        var index=codeItems.SelectedIndex;if(index<0||index>=codeRecords.Count){Append("Select a Code file first.");return;}var name=codeRecords[index].Name;
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"code-read",name);if(result.Code!=0){Append("Could not read "+name+": "+result.Error);return;}
        try{using var json=JsonDocument.Parse(result.Output);if(!json.RootElement.TryGetProperty("file",out var file)||!file.TryGetProperty("content",out var content)){Append("Aster returned no file content.");return;}codeName.Text=name;codeEditor.Text=content.GetString()??"";Append("Loaded "+name+" into the editor. Changes remain local until you request approval.");}catch(Exception ex){Append("Could not parse Code file: "+ex.Message);}
    }

    private async Task ProposeCode(string operation)
    {
        var name=codeName.Text.Trim();if(operation=="delete"||operation=="run"){var index=codeItems.SelectedIndex;if(index<0||index>=codeRecords.Count){Append("Select a Code file first.");return;}name=codeRecords[index].Name;if(operation=="run"&&!codeRecords[index].CanRun){Append("Execution is disabled on this runtime: "+codeRecords[index].RunDisabledReason);return;}}if(string.IsNullOrWhiteSpace(name)){Append("Enter a file name.");return;}
        if(operation=="delete"&&MessageBox.Show("Request deletion of "+name+"? The file remains until you approve the proposal in Work.","Confirm deletion request",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
        if(operation=="run"&&MessageBox.Show("Queue this exact file for execution review? It will not run until you approve the request in Work.","Confirm run request",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
        var payload=new Dictionary<string,string>{{"name",name}};if(operation=="create"||operation=="edit")payload["content"]=codeEditor.Text;var temp=Path.Combine(Path.GetTempPath(),"aster-code-"+Guid.NewGuid().ToString("N")+".json");
        try{await File.WriteAllTextAsync(temp,JsonSerializer.Serialize(payload));var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"code-propose",operation,temp);if(result.Code!=0){Append("Code "+operation+" proposal failed: "+result.Error);return;}Append("Code "+operation+" proposal submitted. Review and approve it in Work before it takes effect.");await RefreshActions();}finally{try{File.Delete(temp);}catch{}}
    }

    private async Task RefreshDeliveries()
    {
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"deliveries");
        if(result.Code!=0){Append("Discord delivery outbox unavailable: "+result.Error);return;}
        try{
            using var json=JsonDocument.Parse(result.Output);var list=json.RootElement.TryGetProperty("deliveries",out var items)?items:default;
            deliveryItems.Items.Clear();deliveryRecords.Clear();
            if(list.ValueKind==JsonValueKind.Array)foreach(var item in list.EnumerateArray()){
                string Get(string key)=>item.TryGetProperty(key,out var v)&&v.ValueKind!=JsonValueKind.Null?v.ToString():"";
                var id=Get("id");var status=Get("status");var mode=Get("mode");var channel=Get("channelName");if(string.IsNullOrWhiteSpace(channel))channel=Get("channelId");
                var summary=Get("fileName");if(string.IsNullOrWhiteSpace(summary))summary=Get("content");if(summary.Length>80)summary=summary.Substring(0,80)+"…";
                var label=summary+"  ·  #"+channel+"  ·  "+status.ToUpperInvariant()+"  ·  "+mode;
                deliveryRecords.Add((id,label,status,mode));deliveryItems.Items.Add(label);
            }
            Append("Discord delivery outbox refreshed: "+deliveryRecords.Count+" item(s). Delivery-unknown items are never retried automatically.");
        }catch(Exception ex){Append("Could not read delivery outbox: "+ex.Message);}
    }

    private async Task CreateDelivery()
    {
        var channel=deliveryChannel.Text.Trim();var message=deliveryMessage.Text.Trim();var file=deliveryFile.Text.Trim();var scheduled=deliverySchedule.Text.Trim();
        if(channel.Length==0||(message.Length==0&&file.Length==0)||(message.Length>0&&file.Length>0)){Append("Enter a channel ID and either message text or one Code file attachment.");return;}
        if(deliveryRestartOpener.Checked&&scheduled.Length>0){Append("A next-restart opener cannot also have a scheduled time.");return;}
        var mode=deliveryRestartOpener.Checked?"restart-opener":deliveryOpener.Checked?"opener":scheduled.Length>0?"scheduled":"immediate";
        var payload=new Dictionary<string,string>{{"channelId",channel},{"mode",mode}};if(message.Length>0)payload["content"]=message;if(file.Length>0)payload["fileName"]=file;if(scheduled.Length>0)payload["scheduledAt"]=scheduled;
        var temp=Path.Combine(Path.GetTempPath(),"aster-delivery-"+Guid.NewGuid().ToString("N")+".json");
        try{await File.WriteAllTextAsync(temp,JsonSerializer.Serialize(payload));var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"delivery-propose","",temp);if(result.Code!=0){Append("Delivery proposal failed: "+result.Error);return;}deliveryMessage.Clear();deliveryFile.Clear();Append("Delivery proposal created. It has not been sent; owner approval is required.");await RefreshDeliveries();}
        finally{try{File.Delete(temp);}catch{}}
    }

    private async Task DeliveryAction(string command,string confirmation)
    {
        var index=deliveryItems.SelectedIndex;if(index<0||index>=deliveryRecords.Count){Append("Select a delivery first.");return;}
        var record=deliveryRecords[index];if(string.IsNullOrWhiteSpace(record.Id)){Append("The selected delivery has no valid ID.");return;}
        if(command=="delivery-approve"&&record.Status!="pending-approval"&&confirmation=="false"){Append("Only a pending-approval delivery can be approved.");return;}
        if(command=="delivery-approve"&&record.Status!="pending-approval"&&record.Status!="scheduled"&&record.Status!="armed-for-restart"&&confirmation=="true"){Append("This delivery cannot be sent from its current state.");return;}
        if(command=="delivery-cancel"&&record.Status!="scheduled"&&record.Status!="armed-for-restart"){Append("Only scheduled or restart-armed deliveries can be cancelled.");return;}
        if(command=="delivery-reschedule"&&(record.Status!="scheduled"||string.IsNullOrWhiteSpace(confirmation))){Append("Select a scheduled delivery and enter an ISO-8601 time with timezone.");return;}
        if(command=="delivery-resolve"&&record.Status!="delivery-unknown"){Append("Only an uncertain delivery can be manually resolved.");return;}
        if(command=="delivery-cancel"&&MessageBox.Show("Cancel this pending delivery?","Confirm cancellation",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
        if(command=="delivery-approve"&&confirmation=="true"&&MessageBox.Show("Send this delivery immediately?","Confirm send",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
        if(command=="delivery-resolve"&&MessageBox.Show("Confirm the delivery outcome as "+(confirmation=="true"?"sent":"not sent")+"? Check Discord first.","Resolve uncertain delivery",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),command,record.Id,confirmation);
        Append(result.Code==0?"Delivery action completed: "+command:"Delivery action failed: "+result.Error);await RefreshDeliveries();
    }

    private static Control Labeled(string title, Control control)
    {
        var panel = new FlowLayoutPanel { AutoSize = true, WrapContents = false, FlowDirection = FlowDirection.TopDown, Margin = new Padding(8,4,14,8) };
        panel.Controls.Add(new Label { Text = title, AutoSize = true, Margin = new Padding(2,2,2,5) });
        panel.Controls.Add(control);
        return panel;
    }

    private void ApplySelectedTheme()
    {
        var theme = themeSelect.SelectedItem?.ToString() ?? Preference("theme","Minimal");
        var light = (modeSelect.SelectedItem?.ToString() ?? Preference("mode","Ash Dark")) == "Light";
        var palette = (theme,light) switch {
            ("Celestial",true) => (Color.FromArgb(240,243,255),Color.White,Color.FromArgb(54,94,219),Color.FromArgb(24,38,79),Color.FromArgb(83,107,155)),
            ("Celestial",false) => (Color.FromArgb(16,21,47),Color.FromArgb(25,31,66),Color.FromArgb(156,199,255),Color.FromArgb(241,244,255),Color.FromArgb(182,196,232)),
            ("Fantasy",true) => (Color.FromArgb(248,240,255),Color.White,Color.FromArgb(138,67,184),Color.FromArgb(48,32,61),Color.FromArgb(128,106,141)),
            ("Fantasy",false) => (Color.FromArgb(33,20,47),Color.FromArgb(45,28,64),Color.FromArgb(224,167,255),Color.FromArgb(255,243,255),Color.FromArgb(203,181,216)),
            ("Aurora",true) => (Color.FromArgb(233,251,247),Color.White,Color.FromArgb(8,127,114),Color.FromArgb(20,58,55),Color.FromArgb(92,130,122)),
            ("Aurora",false) => (Color.FromArgb(8,31,37),Color.FromArgb(16,45,50),Color.FromArgb(105,240,197),Color.FromArgb(233,255,248),Color.FromArgb(165,206,194)),
            ("Ember",true) => (Color.FromArgb(255,242,233),Color.White,Color.FromArgb(195,78,45),Color.FromArgb(60,33,27),Color.FromArgb(140,106,92)),
            ("Ember",false) => (Color.FromArgb(36,20,15),Color.FromArgb(50,28,21),Color.FromArgb(255,149,102),Color.FromArgb(255,241,232),Color.FromArgb(216,183,165)),
            (_,true) => (Color.FromArgb(234,242,250),Color.White,Color.FromArgb(23,111,145),Color.FromArgb(23,43,64),Color.FromArgb(91,116,139)),
            _ => (Color.FromArgb(7,19,38),Color.FromArgb(13,28,51),Color.FromArgb(123,203,255),Color.FromArgb(234,245,255),Color.FromArgb(166,190,213))
        };
        BackColor = palette.Item1;
        ForeColor = palette.Item4;
        ApplyThemeToControls(this,palette.Item1,palette.Item2,palette.Item3,palette.Item4,palette.Item5);
        trayIcon.Text = "Aster Companion · " + theme;
    }

    private static void ApplyThemeToControls(Control parent,Color background,Color surface,Color accent,Color foreground,Color muted)
    {
        foreach(Control control in parent.Controls) {
            control.BackColor = control is TabControl ? background : surface;
            control.ForeColor = foreground;
            if(control is Button button) {
                button.BackColor = Color.FromArgb((background.R+accent.R)/2,(background.G+accent.G)/2,(background.B+accent.B)/2);
                button.ForeColor = foreground;
                button.FlatStyle = FlatStyle.Flat;
                button.FlatAppearance.BorderColor = accent;
                button.UseVisualStyleBackColor = false;
            } else if(control is TextBox box) {
                box.BackColor = background;
                box.ForeColor = foreground;
            } else if(control is ListView list) {
                list.BackColor = background;
                list.ForeColor = foreground;
            } else if(control is Label label) {
                label.BackColor = Color.Transparent;
                label.ForeColor = foreground;
            } else if(control is CheckBox check) {
                check.BackColor = Color.Transparent;
                check.ForeColor = foreground;
            } else if(control is ComboBox combo) {
                combo.BackColor = surface;
                combo.ForeColor = foreground;
            } else if(control is TabPage) {
                control.BackColor = background;
            } else if(control is FlowLayoutPanel || control is TableLayoutPanel || control is Panel) {
                control.BackColor = background;
            }
            if(control.HasChildren) ApplyThemeToControls(control,background,surface,accent,foreground,muted);
        }
    }

    private void RefreshDeviceSummary()
    {
        var node = "Not detected";
        try { var psi = new ProcessStartInfo("node.exe","--version") { UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true }; using var p=Process.Start(psi); if(p!=null){node=p.StandardOutput.ReadToEnd().Trim();p.WaitForExit();} } catch { }
        var process = Process.GetProcessesByName("node").Length > 0 ? "Node process detected" : "No Node process detected";
        deviceSummary.Text = "WINDOWS DEVICE\r\n" +
            "OS: " + Environment.OSVersion + "\r\n" +
            "Architecture: " + (Environment.Is64BitOperatingSystem ? "x64" : "x86") + "\r\n" +
            "Machine: " + Environment.MachineName + "\r\n" +
            "User: " + Environment.UserName + "\r\n" +
            "Node.js: " + node + "\r\n" +
            "Aster: " + process + "\r\n" +
            "Dashboard: http://127.0.0.1:8787\r\n" +
            "Local API: http://127.0.0.1:8788";
    }

    private static void OpenPath(string path)
    {
        Directory.CreateDirectory(path);
        Process.Start(new ProcessStartInfo("explorer.exe", "\"" + path + "\"") { UseShellExecute = true });
    }

    private void AddButton(FlowLayoutPanel panel,string label,Func<Task> action)
    {
        var button = new Button { Text=label,AutoSize=true,MinimumSize=new Size(138,42),Height=42,FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(37,55,78),ForeColor=Color.White,Margin=new Padding(5),Padding=new Padding(12,4,12,4),UseVisualStyleBackColor=false };
        button.FlatAppearance.BorderColor=Color.FromArgb(68,94,126);
        button.Click+=async(_,_)=>{button.Enabled=false;try{await action();}catch(Exception ex){Append("Action failed: "+ex.Message);}finally{button.Enabled=true;}};
        panel.Controls.Add(button);
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if ((keyData & Keys.Control) == Keys.Control)
        {
            var key = keyData & Keys.KeyCode;
            if (key == Keys.D1) { _ = Execute("dashboard"); return true; }
            if (key == Keys.D2) { _ = Execute("memory-workspace"); return true; }
            if (key == Keys.D3) { _ = Execute("status"); return true; }
            if (key == Keys.D4) { _ = Execute("logs"); return true; }
            if (key == Keys.D5) { _ = RefreshActions(); return true; }
            if (key == Keys.D6) { navigation.SelectedTab = navigation.TabPages["Work"]; _ = RefreshTasks(); return true; }
            if (key == Keys.D7) { navigation.SelectedTab = navigation.TabPages["Code"]; _ = RefreshCodeFiles(); return true; }
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    private Task OpenSetup()
    {
        var cmd=Path.Combine(root,"Aster.cmd");
        if(!File.Exists(cmd)){Append("Aster.cmd is missing from this package.");return Task.CompletedTask;}
        Process.Start(new ProcessStartInfo("cmd.exe"){Arguments="/k \""+cmd+"\" setup",WorkingDirectory=root,UseShellExecute=true});
        return Task.CompletedTask;
    }

    private async Task Execute(string command)
    {
        if(command=="dashboard"){Process.Start(new ProcessStartInfo("http://127.0.0.1:8787"){UseShellExecute=true});return;}
        if(command=="memory-workspace"){Process.Start(new ProcessStartInfo("http://127.0.0.1:8787/#memory"){UseShellExecute=true});return;}
        if(command=="app-update"){
            var installer=Path.Combine(root,"scripts","install-windows.ps1");
            if(!File.Exists(installer)){Append("Windows installer is missing from this package.");return;}
            var commandLine="Start-Sleep -Seconds 3; & '"+installer.Replace("'","''")+"' -InstallDirectory '"+root.Replace("'","''")+"'";
            var psi=new ProcessStartInfo("powershell.exe"){UseShellExecute=false,CreateNoWindow=false,WorkingDirectory=root};
            psi.ArgumentList.Add("-NoLogo");psi.ArgumentList.Add("-NoProfile");psi.ArgumentList.Add("-ExecutionPolicy");psi.ArgumentList.Add("Bypass");psi.ArgumentList.Add("-Command");psi.ArgumentList.Add(commandLine);
            Process.Start(psi);Append("Windows Companion update started. Aster will close so the installer can replace the running application.");exiting=true;pollTimer.Stop();trayIcon.Visible=false;BeginInvoke(new Action(Close));return;
        }
        if(command=="logs"){var log=Path.Combine(root,"logs","aster.out.log");Append(File.Exists(log)?await File.ReadAllTextAsync(log):"No logs yet.");return;}
        if(command=="terminal"){Process.Start(new ProcessStartInfo("powershell.exe","-NoLogo -NoExit -Command Set-Location -LiteralPath '"+root.Replace("'","''")+"'"){UseShellExecute=true});return;}
        if(command=="files"){
            using var picker=new OpenFileDialog{Title="Choose a file to inspect",CheckFileExists=true};
            if(picker.ShowDialog(this)==DialogResult.OK){var info=new FileInfo(picker.FileName);Append("Selected file: "+info.FullName+"\r\nSize: "+info.Length+" bytes\r\nModified: "+info.LastWriteTime);}
            return;
        }
        if(command=="index"){
            using var picker=new FolderBrowserDialog{Description="Choose a folder to remember in Aster Companion"};
            if(picker.ShowDialog(this)==DialogResult.OK){preferences["indexedFolder"]=picker.SelectedPath;Directory.CreateDirectory(Path.GetDirectoryName(preferencesPath)!);File.WriteAllText(preferencesPath,JsonSerializer.Serialize(preferences,new JsonSerializerOptions{WriteIndented=true}));Append("Folder saved for quick access: "+picker.SelectedPath);}
            return;
        }
        if(command=="browse-index"){
            var folder=Preference("indexedFolder","");
            if(string.IsNullOrWhiteSpace(folder)||!Directory.Exists(folder)){Append("No saved folder is available. Use Index folder first.");return;}
            OpenPath(folder);return;
        }
        if(command=="clipboard"){var value=Clipboard.ContainsText()?Clipboard.GetText():"The Windows clipboard does not currently contain text.";Append(value);return;}
        if(command=="inbox"||command=="actions"||command=="connect-alerts"){await RefreshActions();return;}
        if(command=="identity-status"){await RefreshIdentity();return;}
        if(command=="memory-status"||command=="memory-verify"||command=="memory-optimize"){await MemoryCommand(command);return;}
        if(command=="test-alerts"){trayIcon.ShowBalloonTip(4000,"Aster Companion","This is a local Windows tray notification test.",ToolTipIcon.Info);Append("Windows tray notification test sent.");return;}
        if(command=="stop-alerts"){pollTimer.Stop();Append("Pending-action polling paused.");return;}
        if(command=="health")command="doctor";
        if(command=="memory")command="memory-workspace";
        var script=Path.Combine(root,"windows","aster.ps1");
        if(!File.Exists(script)){Append("Aster scripts are missing. Extract the complete Windows package.");return;}
        if(command=="setup"){await OpenSetup();return;}
        var result=await RunPowerShell(script,command);
        Append("> Aster "+command+"\r\n"+result.Output+"\r\n"+result.Error+"\r\nExit code: "+result.Code);
    }

    private async Task RefreshIdentity()
    {
        var script=Path.Combine(root,"windows","companion-api.ps1");
        if(!File.Exists(script))return;
        var result=await RunPowerShell(script,"identity-status");
        if(result.Code!=0){Append("Identity status unavailable: "+result.Error);return;}
        try{
            using var json=JsonDocument.Parse(result.Output);
            var identity=json.RootElement.TryGetProperty("identity",out var value)?value:json.RootElement;
            var mode=identity.TryGetProperty("mode",out var modeValue)?modeValue.GetString():null;
            if(!string.IsNullOrWhiteSpace(mode)&&activityMode.Items.Contains(mode))activityMode.SelectedItem=mode;
            Append("Aster activity mode: "+(mode??"unknown")+" · "+(identity.TryGetProperty("persistent",out var persistent)&&persistent.GetBoolean()?"saved locally":"not persistent"));
        }catch(Exception ex){Append("Could not read identity status: "+ex.Message);}
    }

    private async Task SaveActivityMode()
    {
        var mode=activityMode.SelectedItem?.ToString()??"balanced";
        var script=Path.Combine(root,"windows","companion-api.ps1");
        var result=await RunPowerShell(script,"identity-mode",mode);
        Append(result.Code==0?"Activity mode updated: "+mode:"Activity mode update failed: "+result.Error);
        if(result.Code==0)await RefreshIdentity();
    }

    private void SaveChatSessionPreference()
    {
        preferences["chatSession"]=currentChatSessionId;
        Directory.CreateDirectory(Path.GetDirectoryName(preferencesPath)!);
        File.WriteAllText(preferencesPath,JsonSerializer.Serialize(preferences,new JsonSerializerOptions{WriteIndented=true}));
    }

    private async Task RefreshChatSessions()
    {
        preferences["chatDraft:"+currentChatSessionId]=chatInput.Text;SaveChatSessionPreference();
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-conversations");
        if(result.Code!=0){Append("Could not load saved chats: "+result.Error);return;}
        try{
            using var json=JsonDocument.Parse(result.Output);var list=json.RootElement.TryGetProperty("conversations",out var items)?items:default;
            loadingChatSessions=true;chatSessionSelect.Items.Clear();chatSessionRecords.Clear();
            if(list.ValueKind==JsonValueKind.Array)foreach(var item in list.EnumerateArray()){
                string Get(string key)=>item.TryGetProperty(key,out var v)&&v.ValueKind!=JsonValueKind.Null?v.ToString():"";
                var id=Get("sessionId");if(string.IsNullOrWhiteSpace(id))continue;
                var title=Get("title");if(string.IsNullOrWhiteSpace(title))title="New conversation";
                var preview=Get("preview");var count=item.TryGetProperty("messageCount",out var countValue)?countValue.ToString():"0";
                chatSessionRecords.Add((id,title,preview));chatSessionSelect.Items.Add(title+"  ·  "+count+" messages");
            }
            var selected=chatSessionRecords.FindIndex(x=>x.Id==currentChatSessionId);
            var archived=selected>=0;
            if(!archived){chatSessionRecords.Add((currentChatSessionId,"New conversation",""));chatSessionSelect.Items.Add("New conversation  ·  current");selected=chatSessionRecords.Count-1;}
            chatSessionSelect.SelectedIndex=selected;loadingChatSessions=false;
            if(archived)await LoadChatSession(currentChatSessionId);else chatTranscript.Clear();
            chatInput.Text=Preference("chatDraft:"+currentChatSessionId,"");
            Append("Loaded "+chatSessionRecords.Count+" chat session(s).");
        }catch(Exception ex){loadingChatSessions=false;Append("Could not parse saved chats: "+ex.Message);}
    }

    private async Task LoadChatSession(string sessionId)
    {
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-conversation",sessionId);
        chatTranscript.Clear();
        if(result.Code!=0){AppendChat("ASTER: "+result.Error);return;}
        try{using var json=JsonDocument.Parse(result.Output);if(!json.RootElement.TryGetProperty("messages",out var messages)||messages.ValueKind!=JsonValueKind.Array)return;
            foreach(var message in messages.EnumerateArray()){var role=message.TryGetProperty("role",out var roleValue)?roleValue.ToString():"assistant";var content=message.TryGetProperty("content",out var contentValue)?contentValue.ToString():"";if(string.IsNullOrWhiteSpace(content))continue;AppendChat((role=="user"?"YOU: ":"ASTER: ")+content);}
        }catch(Exception ex){Append("Could not load chat transcript: "+ex.Message);}
    }

    private async Task NewChatSession()
    {
        preferences["chatDraft:"+currentChatSessionId]=chatInput.Text;
        currentChatSessionId="windows-"+Guid.NewGuid().ToString("N");SaveChatSessionPreference();chatTranscript.Clear();chatInput.Clear();
        loadingChatSessions=true;chatSessionSelect.SelectedIndex=-1;loadingChatSessions=false;
        await RefreshChatSessions();Append("Started a new private chat.");
    }

    private async Task RenameChatSession()
    {
        var current=chatSessionRecords.FirstOrDefault(x=>x.Id==currentChatSessionId);
        var title=PromptForText("Rename conversation","Conversation title",current.Title??"New conversation");
        if(title==null)return;title=title.Trim();if(title.Length==0||title.Length>100){Append("Conversation titles must contain 1–100 characters.");return;}
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-conversation-rename",currentChatSessionId,title);
        if(result.Code!=0){Append("Rename failed: "+result.Error);return;}await RefreshChatSessions();
    }


    private async Task DeleteChatSession()
    {
        if(chatSending){Append("Stop the active response before deleting this conversation.");return;}
        var current=chatSessionRecords.FirstOrDefault(x=>x.Id==currentChatSessionId);
        var title=current.Title??"New conversation";
        if(MessageBox.Show(this,"Permanently delete '"+title+"' and its saved transcript? This cannot be undone.","Delete conversation",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-conversation-delete",currentChatSessionId);
        if(result.Code!=0){Append("Delete failed: "+result.Error);return;}
        preferences.Remove("chatDraft:"+currentChatSessionId);
        currentChatSessionId="windows-"+Guid.NewGuid().ToString("N");chatInput.Clear();chatTranscript.Clear();SaveChatSessionPreference();
        await RefreshChatSessions();Append("Conversation deleted.");
    }

    private async Task PollChatActivity(string sessionId,string messageId)
    {
        var seenActive=false;var initialMisses=0;
        while(chatSending&&activeChatMessageId==messageId){
            var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-chat-activity",sessionId,messageId);
            if(result.Code==0){
                try{using var json=JsonDocument.Parse(result.Output);
                    var summary=json.RootElement.TryGetProperty("summary",out var value)?value.ToString():"Working…";
                    var tools=json.RootElement.TryGetProperty("tools",out var list)&&list.ValueKind==JsonValueKind.Array?string.Join(", ",list.EnumerateArray().Select(x=>x.ToString())):"";
                    chatActivityLabel.Text=string.IsNullOrWhiteSpace(tools)?summary:summary+" · "+tools;
                    if(json.RootElement.TryGetProperty("active",out var active)){
                        if(active.ValueKind==JsonValueKind.True)seenActive=true;
                        else if(active.ValueKind==JsonValueKind.False){if(seenActive)return;if(++initialMisses>=10)return;}
                    }
                }catch{}
            }
            await Task.Delay(1200);
        }
    }

    private async Task StopChat()
    {
        if(!chatSending||string.IsNullOrWhiteSpace(activeChatMessageId))return;
        chatStopButton.Enabled=false;chatActivityLabel.Text="Stopping…";
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-chat-cancel",currentChatSessionId,activeChatMessageId);
        if(result.Code!=0){chatStopButton.Enabled=true;chatActivityLabel.Text="Stop request failed";Append("Could not stop Aster: "+result.Error);return;}
        chatActivityLabel.Text="Cancellation requested";
    }

    private async Task ForkChatSession()
    {
        var current=chatSessionRecords.FirstOrDefault(x=>x.Id==currentChatSessionId);
        var newId="windows-"+Guid.NewGuid().ToString("N");var title=("Continuation: "+(current.Title??"New conversation"));if(title.Length>100)title=title.Substring(0,100);
        var payload=JsonSerializer.Serialize(new Dictionary<string,string>{{"newSessionId",newId},{"title",title}});
        preferences["chatDraft:"+currentChatSessionId]=chatInput.Text;SaveChatSessionPreference();
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-conversation-fork",currentChatSessionId,payload);
        if(result.Code!=0){Append("Could not continue in a new chat: "+result.Error);return;}currentChatSessionId=newId;chatInput.Clear();SaveChatSessionPreference();await RefreshChatSessions();
    }

    private string? PromptForText(string title,string label,string initial)
    {
        using var dialog=new Form{Text=title,Width=440,Height=160,StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false};
        var caption=new Label{Text=label,AutoSize=true,Left=12,Top=12};var input=new TextBox{Text=initial,Left=12,Top=36,Width=398};
        var ok=new Button{Text="Save",DialogResult=DialogResult.OK,Left=244,Top=76,Width=78};var cancel=new Button{Text="Cancel",DialogResult=DialogResult.Cancel,Left=332,Top=76,Width=78};
        dialog.Controls.AddRange(new Control[]{caption,input,ok,cancel});dialog.AcceptButton=ok;dialog.CancelButton=cancel;
        return dialog.ShowDialog(this)==DialogResult.OK?input.Text:null;
    }

        private async Task RefreshChatStatus()
    {
        var result=await RunPowerShell(Path.Combine(root,"windows","companion-api.ps1"),"agent-status");
        if(result.Code!=0){chatReady=false;chatStatusLabel.Text="AI unavailable · "+result.Error;chatInput.Enabled=false;return;}
        try{
            using var json=JsonDocument.Parse(result.Output);
            var ready=json.RootElement.TryGetProperty("chatReady",out var top)&&top.ValueKind==JsonValueKind.True;
            string reason=json.RootElement.TryGetProperty("chatUnavailableReason",out var why)?why.ToString():"";
            if(json.RootElement.TryGetProperty("runtime",out var runtime)&&runtime.ValueKind==JsonValueKind.Object){
                if(runtime.TryGetProperty("chatReady",out var nested))ready=ready||nested.ValueKind==JsonValueKind.True;
                if(string.IsNullOrWhiteSpace(reason)&&runtime.TryGetProperty("chatUnavailableReason",out var nestedReason))reason=nestedReason.ToString();
                if(runtime.TryGetProperty("modelProfile",out var profile)&&profile.ValueKind==JsonValueKind.Object&&profile.TryGetProperty("name",out var profileName)&&ready)reason=profileName.ToString();
            }
            chatReady=ready;chatStatusLabel.Text=ready?"AI ready"+(string.IsNullOrWhiteSpace(reason)?"":" · "+reason):"AI unavailable · "+(string.IsNullOrWhiteSpace(reason)?"No ready model is configured.":reason);
            chatInput.Enabled=ready;
        }catch(Exception ex){chatReady=false;chatStatusLabel.Text="AI status unavailable · "+ex.Message;chatInput.Enabled=false;}
    }

    private async Task SendChat()
    {
        if(!chatReady){await RefreshChatStatus();if(!chatReady){Append("Aster Chat is unavailable until a model is ready.");return;}}
        var message=chatInput.Text.Trim();
        if(string.IsNullOrWhiteSpace(message)){Append("Enter a message for Aster first.");return;}
        if(message.Length>48000){Append("Private chat messages are limited to 48,000 characters.");return;}
        if(chatSending)return;
        chatSending=true;activeChatMessageId=Guid.NewGuid().ToString("N");
        preferences["chatDraft:"+currentChatSessionId]=message;SaveChatSessionPreference();
        chatInput.Enabled=false;chatStopButton.Enabled=true;chatStopButton.Visible=true;chatActivityLabel.Text="Preparing request…";
        _=PollChatActivity(currentChatSessionId,activeChatMessageId);
        try{
            var script=Path.Combine(root,"windows","companion-api.ps1");
            var payload=JsonSerializer.Serialize(new Dictionary<string,string>{{"message",message},{"messageId",activeChatMessageId}});
            var result=await RunPowerShell(script,"agent-chat",currentChatSessionId,payload);
            if(result.Code!=0){Append("Private chat failed: "+result.Error);return;}
            using var json=JsonDocument.Parse(result.Output);
            string Get(string key)=>json.RootElement.TryGetProperty(key,out var value)&&value.ValueKind!=JsonValueKind.Null?value.ToString():"";
            AppendChat("YOU: "+message);
            var reply=Get("reply");
            var statusMessage=Get("message");
            if(Get("status")=="cancelled"){AppendChat("ASTER: Response stopped. Your draft is still available.");chatActivityLabel.Text="Stopped";return;}
            var modelSuffix="";
            if(json.RootElement.TryGetProperty("modelInfo",out var modelInfo)&&modelInfo.ValueKind==JsonValueKind.Object){
                string ModelField(string key)=>modelInfo.TryGetProperty(key,out var value)&&value.ValueKind!=JsonValueKind.Null?value.ToString():"";
                var modelLabel=ModelField("modelLabel");
                if(string.IsNullOrWhiteSpace(modelLabel))modelLabel=ModelField("model");
                var role=ModelField("agentRole");
                var provider=ModelField("provider");
                var providerVerified=string.Equals(ModelField("providerVerified"),"True",StringComparison.OrdinalIgnoreCase);
                var verification=string.Equals(ModelField("modelVerified"),"True",StringComparison.OrdinalIgnoreCase)?"model-confirmed":"selected route";
                if(!string.IsNullOrWhiteSpace(modelLabel))modelSuffix="\nMODEL: "+modelLabel+(string.IsNullOrWhiteSpace(role)?"":" · "+role)+(providerVerified&&!string.IsNullOrWhiteSpace(provider)?" · via "+provider:"")+" · "+verification;
            }
            AppendChat(reply.Length>0?"ASTER: "+reply+modelSuffix:"ASTER: "+(statusMessage.Length>0?statusMessage:"Message received; no model response is configured."));
            if(Get("status")=="disabled")AppendChat("No model request was made. AI remains disabled.");
            chatInput.Clear();preferences.Remove("chatDraft:"+currentChatSessionId);SaveChatSessionPreference();chatActivityLabel.Text="Complete";await RefreshChatSessions();
        }catch(Exception ex){Append("Could not read Aster's chat response: "+ex.Message);}
        finally{chatSending=false;activeChatMessageId="";chatStopButton.Enabled=false;chatStopButton.Visible=false;chatInput.Enabled=chatReady;chatInput.Focus();}
    }

    private async Task MemoryCommand(string command)
    {
        var script=Path.Combine(root,"windows","companion-api.ps1");
        if(!File.Exists(script)){Append("Windows Companion API helper is missing.");return;}
        var result=await RunPowerShell(script,command);
        Append(result.Code==0?"Aster "+command+": "+result.Output:"Aster "+command+" failed: "+result.Error);
    }

    private async Task RefreshActions(bool notifyOnNew = false)
    {
        if(isRefreshing)return;
        isRefreshing=true;
        try{
            var script=Path.Combine(root,"windows","companion-api.ps1");
            if(!File.Exists(script)){if(!notifyOnNew)Append("Windows Companion API helper is missing.");return;}
            var result=await RunPowerShell(script,"actions");
            if(result.Code!=0){if(!notifyOnNew)Append("Actions error: "+result.Error);return;}
            using var json=JsonDocument.Parse(result.Output);
            if(!json.RootElement.TryGetProperty("actions",out var list)||list.ValueKind!=JsonValueKind.Array)throw new InvalidDataException("The pending-action response has no actions array.");
            var incoming=new List<PendingAction>();
            foreach(var item in list.EnumerateArray()){
                string Get(string key)=>item.TryGetProperty(key,out var v)&&v.ValueKind!=JsonValueKind.Null?v.ToString():"";
                incoming.Add(new PendingAction(Get("id"),Get("type"),Get("title"),Get("targetName"),Get("preview"),Get("messageId")));
            }
            var newCount=actionsConnected?incoming.Count(x=>!knownActionIds.Contains(x.Id)):0;
            knownActionIds.Clear();
            foreach(var item in incoming)knownActionIds.Add(item.Id);
            pending.Clear();pending.AddRange(incoming);actions.Items.Clear();
            foreach(var action in pending){
                var row=new ListViewItem(action.Type);row.SubItems.Add(action.Title);row.SubItems.Add(action.Target);row.SubItems.Add(action.Preview);row.Tag=action;actions.Items.Add(row);
            }
            actionsConnected=true;
            if(!pollTimer.Enabled)pollTimer.Start();
            if(notifyOnNew&&notifyNewActions.Checked&&newCount>0){
                trayIcon.ShowBalloonTip(5000,"Aster: new approval request",$"{newCount} new proposal(s) are waiting. Open Aster Companion to review them.",ToolTipIcon.Info);
            }else if(!notifyOnNew){
                Append("Loaded "+pending.Count+" pending proposal(s). Background checks run every 60 seconds while the Companion is open or in the tray.");
            }
        }catch(Exception ex){if(!notifyOnNew)Append("Could not read pending actions: "+ex.Message);}
        finally{isRefreshing=false;}
    }

    private async Task ResolveSelected(bool approve)
    {
        if(actions.SelectedItems.Count==0){Append("Select a pending proposal first.");return;}
        var item=(PendingAction)actions.SelectedItems[0].Tag!;
        var confirmation="";
        if(approve && item.Type.Contains("delete",StringComparison.OrdinalIgnoreCase)){
            confirmation="DELETE "+item.MessageId;
            if(string.IsNullOrWhiteSpace(item.MessageId)){Append("Cannot approve deletion: the exact message ID is missing from the proposal.");return;}
            if(MessageBox.Show("This permanently deletes Aster's own Discord message.\r\n\r\n"+confirmation+"\r\n\r\nContinue?","Confirm deletion",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
        }else if(MessageBox.Show((approve?"Approve":"Reject")+" proposal: "+item.Title+"?","Confirm proposal",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
        var script=Path.Combine(root,"windows","companion-api.ps1");
        var result=await RunPowerShell(script,approve?"approve":"reject",item.Id,confirmation);
        Append(result.Code==0?result.Output:"Action failed: "+result.Error);
        await RefreshActions();
    }

    private async Task<(int Code,string Output,string Error)> RunPowerShell(string script,params string[] args)
    {
        var psi=new ProcessStartInfo("powershell.exe"){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
        foreach(var arg in new[]{"-NoLogo","-NoProfile","-ExecutionPolicy","Bypass","-File",script})psi.ArgumentList.Add(arg);
        foreach(var arg in args)psi.ArgumentList.Add(arg);
        try{
            using var p=new Process{StartInfo=psi};
            p.Start();var stdout=p.StandardOutput.ReadToEndAsync();var stderr=p.StandardError.ReadToEndAsync();await p.WaitForExitAsync();
            return(p.ExitCode,await stdout,await stderr);
        }catch(Exception ex){return(1,"",ex.Message);}
    }

    private void ShowFromTray()
    {
        Show();WindowState=FormWindowState.Normal;Activate();BringToFront();
    }

    private void ExitFromTray()
    {
        exiting=true;pollTimer.Stop();trayIcon.Visible=false;Close();
    }

    private void HandleFormClosing(object? sender,FormClosingEventArgs e)
    {
        try{preferences["chatDraft:"+currentChatSessionId]=chatInput.Text;SaveChatSessionPreference();}catch{}
        if(e.CloseReason==CloseReason.UserClosing&&!exiting&&keepInTray.Checked){
            e.Cancel=true;Hide();
            if(!trayCloseNoticeShown){
                trayIcon.ShowBalloonTip(3500,"Aster Companion is still running","Use the Aster tray icon to reopen the Companion or choose Exit.",ToolTipIcon.Info);
                trayCloseNoticeShown=true;
            }
            return;
        }
        pollTimer.Stop();pollTimer.Dispose();chatScrollTimer.Stop();chatScrollTimer.Dispose();trayIcon.Visible=false;trayIcon.Dispose();
    }

    private bool IsChatAtBottom()
    {
        if(chatTranscript.IsDisposed||chatTranscript.TextLength==0)return true;
        var last=chatTranscript.GetPositionFromCharIndex(Math.Max(0,chatTranscript.TextLength-1));
        return last.Y + chatTranscript.Font.Height <= chatTranscript.ClientSize.Height + 2;
    }

    private void UpdateChatBottomButton()
    {
        if(chatBottomButton.IsDisposed)return;
        chatBottomButton.Visible=navigation.SelectedTab?.Text=="Chat"&&!IsChatAtBottom();
    }

    private void ScrollChatToBottom()
    {
        if(chatTranscript.IsDisposed)return;
        chatTranscript.SelectionStart=chatTranscript.TextLength;
        chatTranscript.SelectionLength=0;
        chatTranscript.ScrollToCaret();
        UpdateChatBottomButton();
    }

    private void AppendChat(string text)
    {
        if(chatTranscript.IsDisposed)return;
        if(chatTranscript.InvokeRequired){
            chatTranscript.BeginInvoke(new Action(()=>{
                if(chatTranscript.IsDisposed)return;
                chatTranscript.AppendText(text+Environment.NewLine+Environment.NewLine);
                UpdateChatBottomButton();
            }));
            return;
        }
        chatTranscript.AppendText(text+Environment.NewLine+Environment.NewLine);
        UpdateChatBottomButton();
    }

    private void Append(string text)
    {
        if(output.IsDisposed)return;
        if(output.InvokeRequired)output.BeginInvoke(new Action(()=>output.AppendText(text+Environment.NewLine)));
        else output.AppendText(text+Environment.NewLine);
    }
}
