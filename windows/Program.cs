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
        Application.Run(new CompanionForm());
    }
}

internal sealed record PendingAction(string Id,string Type,string Title,string Target,string Preview,string MessageId);

internal sealed class CompanionForm : Form
{
    private readonly string root=AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
    private readonly TextBox output=new(){Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Fill,BackColor=Color.FromArgb(17,23,34),ForeColor=Color.Gainsboro,Font=new Font("Consolas",9)};
    private readonly ComboBox activityMode=new(){DropDownStyle=ComboBoxStyle.DropDownList,Width=135,Margin=new Padding(5)};
    private readonly TextBox chatInput=new(){Width=360,Height=30,PlaceholderText="Message Aster privately…",Margin=new Padding(5)};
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

    public CompanionForm()
    {
        Text="Aster Companion";MinimumSize=new Size(780,580);Size=new Size(1020,720);BackColor=Color.FromArgb(11,16,26);ForeColor=Color.White;StartPosition=FormStartPosition.CenterScreen;
        var header=new Label{Text="ASTER  /  WINDOWS COMPANION",Dock=DockStyle.Top,Height=58,TextAlign=ContentAlignment.MiddleLeft,Padding=new Padding(18,0,0,0),Font=new Font("Segoe UI Semibold",15),ForeColor=Color.White,BackColor=Color.FromArgb(22,31,47)};
        var buttons=new FlowLayoutPanel{Dock=DockStyle.Top,Height=320,Padding=new Padding(10),BackColor=Color.FromArgb(15,22,35),WrapContents=true};
        AddButton(buttons,"Run",async()=>await Execute("run"));
        AddButton(buttons,"Start",async()=>await Execute("start"));
        AddButton(buttons,"Stop",async()=>await Execute("stop"));
        AddButton(buttons,"Restart",async()=>await Execute("restart"));
        AddButton(buttons,"Status",async()=>await Execute("status"));
        AddButton(buttons,"Update",async()=>await Execute("update"));
        AddButton(buttons,"Deploy commands",async()=>await Execute("deploy"));
        AddButton(buttons,"Backup",async()=>await Execute("backup"));
        AddButton(buttons,"Doctor",async()=>await Execute("doctor"));
        AddButton(buttons,"Check",async()=>await Execute("check"));
        AddButton(buttons,"Shortcuts",async()=>await Execute("shortcuts"));
        AddButton(buttons,"Logs",async()=>await Execute("logs"));
        AddButton(buttons,"Dashboard",async()=>await Execute("dashboard"));
        AddButton(buttons,"Memory Workspace",async()=>await Execute("memory-workspace"));
        AddButton(buttons,"API docs",async()=>await Execute("api-docs"));
        AddButton(buttons,"Setup",OpenSetup);
        activityMode.Items.AddRange(new object[]{"balanced","focused","creative","quiet"});activityMode.SelectedItem="balanced";
        buttons.Controls.Add(activityMode);
        AddButton(buttons,"Save mode",SaveActivityMode);
        buttons.Controls.Add(chatInput);
        AddButton(buttons,"Send private chat",SendChat);
        AddButton(buttons,"Refresh identity",RefreshIdentity);
        AddButton(buttons,"Memory status",()=>MemoryCommand("memory-status"));
        AddButton(buttons,"Verify Memory",()=>MemoryCommand("memory-verify"));
        AddButton(buttons,"Optimize Memory",()=>MemoryCommand("memory-optimize"));
        AddButton(buttons,"Connect / Actions",async()=>await RefreshActions());
        AddButton(buttons,"Approve selected",()=>ResolveSelected(true));
        AddButton(buttons,"Reject selected",()=>ResolveSelected(false));
        buttons.Controls.Add(keepInTray);
        buttons.Controls.Add(notifyNewActions);
        actions.Columns.Add("Type",130);actions.Columns.Add("Proposal",190);actions.Columns.Add("Target",160);actions.Columns.Add("Preview",430);
        Controls.Add(output);Controls.Add(actions);Controls.Add(buttons);Controls.Add(header);

        var trayMenu=new ContextMenuStrip();
        trayMenu.Items.Add("Open Aster Companion",null,(_,_)=>ShowFromTray());
        trayMenu.Items.Add("Refresh pending actions",null,async(_,_)=>await RefreshActions());
        trayMenu.Items.Add(new ToolStripSeparator());
        trayMenu.Items.Add("Exit Aster Companion",null,(_,_)=>ExitFromTray());
        trayIcon.ContextMenuStrip=trayMenu;
        trayIcon.DoubleClick+=(_,_)=>ShowFromTray();
        trayIcon.BalloonTipClicked+=(_,_)=>ShowFromTray();
        pollTimer.Tick+=async(_,_)=>await RefreshActions(true);
        FormClosing+=HandleFormClosing;
        Shown+=async(_,_)=>{await Execute("status");await RefreshIdentity();await RefreshActions();};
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
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    private static void AddButton(FlowLayoutPanel panel,string label,Func<Task> action)
    {
        var button=new Button{Text=label,AutoSize=true,Height=36,FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(37,55,78),ForeColor=Color.White,Margin=new Padding(5)};
        button.FlatAppearance.BorderColor=Color.FromArgb(68,94,126);
        button.Click+=async(_,_)=>await action();
        panel.Controls.Add(button);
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
        if(command=="memory-workspace"){Process.Start(new ProcessStartInfo("http://127.0.0.1:8787/#memory"){UseShellExecute=true});return;}
        if(command=="logs"){var log=Path.Combine(root,"logs","aster.out.log");Append(File.Exists(log)?await File.ReadAllTextAsync(log):"No logs yet.");return;}
        var script=Path.Combine(root,"windows","aster.ps1");
        if(!File.Exists(script)){Append("Aster scripts are missing. Extract the complete Windows package.");return;}
        if(command=="setup"){Append("Run Aster.cmd setup in Command Prompt or PowerShell for hidden token input.");return;}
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

    private async Task SendChat()
    {
        var message=chatInput.Text.Trim();
        if(string.IsNullOrWhiteSpace(message)){Append("Enter a message for Aster first.");return;}
        if(message.Length>12000){Append("Private chat messages are limited to 12,000 characters.");return;}
        chatInput.Enabled=false;
        try{
            var script=Path.Combine(root,"windows","companion-api.ps1");
            var result=await RunPowerShell(script,"agent-chat",message);
            if(result.Code!=0){Append("Private chat failed: "+result.Error);return;}
            using var json=JsonDocument.Parse(result.Output);
            string Get(string key)=>json.RootElement.TryGetProperty(key,out var value)&&value.ValueKind!=JsonValueKind.Null?value.ToString():"";
            Append("YOU: "+message);
            var reply=Get("reply");
            var statusMessage=Get("message");
            Append(reply.Length>0?"ASTER: "+reply:"ASTER: "+(statusMessage.Length>0?statusMessage:"Message received; no model response is configured."));
            if(Get("status")=="disabled")Append("No model request was made. AI remains disabled.");
            chatInput.Clear();
        }catch(Exception ex){Append("Could not read Aster's chat response: "+ex.Message);}
        finally{chatInput.Enabled=true;chatInput.Focus();}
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
        if(e.CloseReason==CloseReason.UserClosing&&!exiting&&keepInTray.Checked){
            e.Cancel=true;Hide();
            if(!trayCloseNoticeShown){
                trayIcon.ShowBalloonTip(3500,"Aster Companion is still running","Use the Aster tray icon to reopen the Companion or choose Exit.",ToolTipIcon.Info);
                trayCloseNoticeShown=true;
            }
            return;
        }
        pollTimer.Stop();pollTimer.Dispose();trayIcon.Visible=false;trayIcon.Dispose();
    }

    private void Append(string text)
    {
        if(output.IsDisposed)return;
        if(output.InvokeRequired)output.BeginInvoke(new Action(()=>output.AppendText(text+Environment.NewLine)));
        else output.AppendText(text+Environment.NewLine);
    }
}
