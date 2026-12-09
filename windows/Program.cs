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
    private readonly ListView actions=new(){View=View.Details,FullRowSelect=true,GridLines=true,Dock=DockStyle.Fill,BackColor=Color.FromArgb(17,23,34),ForeColor=Color.Gainsboro};
    private readonly RichTextBox chatLog=new(){ReadOnly=true,Dock=DockStyle.Fill,BackColor=Color.FromArgb(17,23,34),ForeColor=Color.Gainsboro,BorderStyle=BorderStyle.FixedSingle,Font=new Font("Segoe UI",10)};
    private readonly TextBox chatInput=new(){Multiline=true,AcceptsReturn=true,ScrollBars=ScrollBars.Vertical,MaxLength=12000,Dock=DockStyle.Top,Height=66,BackColor=Color.FromArgb(17,23,34),ForeColor=Color.White,BorderStyle=BorderStyle.FixedSingle};
    private readonly Label chatStatus=new(){Text="Checking private Companion chat…",AutoSize=true,Dock=DockStyle.Top,ForeColor=Color.LightSteelBlue,Padding=new Padding(6,9,6,4)};
    private readonly Button sendChatButton=new(){Text="Send to Aster",AutoSize=true,Height=34,Enabled=false};
    private readonly List<PendingAction> pending=new();
    private readonly HashSet<string> knownActionIds=new(StringComparer.OrdinalIgnoreCase);
    private readonly NotifyIcon trayIcon=new(){Icon=SystemIcons.Application,Text="Aster Companion",Visible=true};
    private readonly System.Windows.Forms.Timer pollTimer=new(){Interval=60_000};
    private readonly CheckBox keepInTray=new(){Text="Keep running in tray when window closes",AutoSize=true,Checked=false,ForeColor=Color.Gainsboro,BackColor=Color.Transparent,Margin=new Padding(8,12,8,4)};
    private readonly CheckBox notifyNewActions=new(){Text="Notify about new proposals",AutoSize=true,Checked=true,ForeColor=Color.Gainsboro,BackColor=Color.Transparent,Margin=new Padding(8,12,8,4)};
    private string chatSessionId=NewChatSessionId();
    private bool actionsConnected;
    private bool isRefreshing;
    private bool chatSending;
    private bool exiting;
    private bool trayCloseNoticeShown;

    private static string NewChatSessionId()=>"windows-"+Guid.NewGuid().ToString("N");

    public CompanionForm()
    {
        Text="Aster Companion";MinimumSize=new Size(780,580);Size=new Size(1020,760);BackColor=Color.FromArgb(11,16,26);ForeColor=Color.White;StartPosition=FormStartPosition.CenterScreen;
        var header=new Label{Text="ASTER  /  WINDOWS COMPANION",Dock=DockStyle.Top,Height=58,TextAlign=ContentAlignment.MiddleLeft,Padding=new Padding(18,0,0,0),Font=new Font("Segoe UI Semibold",15),ForeColor=Color.White,BackColor=Color.FromArgb(22,31,47)};
        var tabs=new TabControl{Dock=DockStyle.Fill,Padding=new Point(16,6)};
        var controlPage=new TabPage("Control Centre"){BackColor=Color.FromArgb(11,16,26),ForeColor=Color.White};
        var approvalPage=new TabPage("Approvals"){BackColor=Color.FromArgb(11,16,26),ForeColor=Color.White};
        var chatPage=new TabPage("Private Aster Chat"){BackColor=Color.FromArgb(11,16,26),ForeColor=Color.White};

        var buttons=new FlowLayoutPanel{Dock=DockStyle.Top,Height=180,Padding=new Padding(10),BackColor=Color.FromArgb(15,22,35),WrapContents=true};
        AddButton(buttons,"Start",async()=>await Execute("start"));
        AddButton(buttons,"Stop",async()=>await Execute("stop"));
        AddButton(buttons,"Restart",async()=>await Execute("restart"));
        AddButton(buttons,"Status",async()=>await Execute("status"));
        AddButton(buttons,"Update",async()=>await Execute("update"));
        AddButton(buttons,"Deploy commands",async()=>await Execute("deploy"));
        AddButton(buttons,"Backup",async()=>await Execute("backup"));
        AddButton(buttons,"Doctor",async()=>await Execute("doctor"));
        AddButton(buttons,"Logs",async()=>await Execute("logs"));
        AddButton(buttons,"Dashboard",async()=>await Execute("dashboard"));
        AddButton(buttons,"API docs",async()=>await Execute("api-docs"));
        AddButton(buttons,"Setup",OpenSetup);
        AddButton(buttons,"Connect / Actions",async()=>await RefreshActions());
        buttons.Controls.Add(keepInTray);
        buttons.Controls.Add(notifyNewActions);

        actions.Columns.Add("Type",130);actions.Columns.Add("Proposal",190);actions.Columns.Add("Target",160);actions.Columns.Add("Preview",430);
        var approvalToolbar=new FlowLayoutPanel{Dock=DockStyle.Top,Height=52,Padding=new Padding(8),BackColor=Color.FromArgb(15,22,35)};
        AddButton(approvalToolbar,"Refresh proposals",async()=>await RefreshActions());
        AddButton(approvalToolbar,"Approve selected",()=>ResolveSelected(true));
        AddButton(approvalToolbar,"Reject selected",()=>ResolveSelected(false));

        var chatComposer=new Panel{Dock=DockStyle.Bottom,Height=154,Padding=new Padding(10),BackColor=Color.FromArgb(15,22,35)};
        var chatActions=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=42,Padding=new Padding(2),BackColor=Color.Transparent};
        var clearChatButton=new Button{Text="New chat",AutoSize=true,Height=34};
        var refreshChatButton=new Button{Text="Refresh status",AutoSize=true,Height=34};
        chatActions.Controls.Add(sendChatButton);chatActions.Controls.Add(clearChatButton);chatActions.Controls.Add(refreshChatButton);
        chatComposer.Controls.Add(chatActions);
        chatComposer.Controls.Add(chatInput);
        chatComposer.Controls.Add(chatStatus);
        chatLog.Text="ASTER PRIVATE CHAT\r\n\r\nThis conversation is sent only to your local Aster runtime. Until an approved AI provider is configured, Aster will prepare context but will not generate a model response. No external model request is made.";
        sendChatButton.Click+=async(_,_)=>await SendChat();
        chatInput.KeyDown+=async(_,e)=>{if(e.KeyCode==Keys.Enter&&!e.Shift){e.SuppressKeyPress=true;await SendChat();}};
        clearChatButton.Click+=(_,_)=>StartNewChat();
        refreshChatButton.Click+=async(_,_)=>await RefreshAgentStatus();

        controlPage.Controls.Add(output);controlPage.Controls.Add(buttons);
        approvalPage.Controls.Add(actions);approvalPage.Controls.Add(approvalToolbar);
        chatPage.Controls.Add(chatLog);chatPage.Controls.Add(chatComposer);
        tabs.TabPages.Add(controlPage);tabs.TabPages.Add(approvalPage);tabs.TabPages.Add(chatPage);
        Controls.Add(tabs);Controls.Add(header);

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
        Shown+=async(_,_)=>{await Execute("status");await RefreshAgentStatus();};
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
        if(command=="logs"){var log=Path.Combine(root,"logs","aster.out.log");Append(File.Exists(log)?await File.ReadAllTextAsync(log):"No logs yet.");return;}
        var script=Path.Combine(root,"windows","aster.ps1");
        if(!File.Exists(script)){Append("Aster scripts are missing. Extract the complete Windows package.");return;}
        if(command=="setup"){Append("Run Aster.cmd setup in Command Prompt or PowerShell for hidden token input.");return;}
        var result=await RunPowerShell(script,command);
        Append("> Aster "+command+"\r\n"+result.Output+"\r\n"+result.Error+"\r\nExit code: "+result.Code);
    }

    private async Task RefreshAgentStatus()
    {
        var script=Path.Combine(root,"windows","companion-api.ps1");
        var result=await RunPowerShell(script,30,"agent-status");
        if(result.Code!=0){chatStatus.Text="Aster chat unavailable: "+(result.Error.Length>0?result.Error:result.Output);sendChatButton.Enabled=false;return;}
        try{
            using var json=JsonDocument.Parse(result.Output);
            var runtime=json.RootElement.TryGetProperty("runtime",out var value)?value:default;
            var enabled=runtime.ValueKind==JsonValueKind.Object&&runtime.TryGetProperty("modelCallsEnabled",out var calls)&&calls.ValueKind==JsonValueKind.True;
            var mode=runtime.ValueKind==JsonValueKind.Object&&runtime.TryGetProperty("mode",out var modeValue)?modeValue.ToString():"unknown";
            chatStatus.Text=enabled?"Connected · approved provider active":"Connected · generation disabled ("+mode+") · no model calls";
            sendChatButton.Enabled=!chatSending;
        }catch(Exception ex){chatStatus.Text="Could not read Aster runtime status: "+ex.Message;sendChatButton.Enabled=false;}
    }

    private async Task SendChat()
    {
        var message=chatInput.Text.Trim();
        if(chatSending||message.Length==0)return;
        chatSending=true;sendChatButton.Enabled=false;chatInput.Enabled=false;
        AppendChat("YOU",message);
        chatStatus.Text="Sending to the local Aster runtime…";
        try{
            var script=Path.Combine(root,"windows","companion-api.ps1");
            var result=await RunPowerShell(script,30,"chat","","",message,chatSessionId);
            if(result.Code!=0)throw new InvalidOperationException(result.Error.Length>0?result.Error:result.Output);
            using var json=JsonDocument.Parse(result.Output);
            var rootElement=json.RootElement;
            var reply=rootElement.TryGetProperty("reply",out var replyValue)&&replyValue.ValueKind==JsonValueKind.String?replyValue.GetString():null;
            var status=rootElement.TryGetProperty("status",out var statusValue)?statusValue.ToString():"unknown";
            var explanation=rootElement.TryGetProperty("message",out var messageValue)&&messageValue.ValueKind==JsonValueKind.String?messageValue.GetString():null;
            if(!string.IsNullOrWhiteSpace(reply))AppendChat("ASTER",reply);
            else AppendChat("ASTER · "+status,(explanation??"Aster received the message. No generated response was returned."));
            chatInput.Clear();
            chatStatus.Text=status=="disabled"?"Message received · context prepared · no model request made":status=="complete"?"Aster replied.":"Message received · "+status;
        }catch(Exception ex){AppendChat("SYSTEM","Could not send message: "+ex.Message);chatStatus.Text="Chat request failed.";}
        finally{chatSending=false;chatInput.Enabled=true;sendChatButton.Enabled=true;chatInput.Focus();}
    }

    private void AppendChat(string speaker,string message)
    {
        if(chatLog.IsDisposed)return;
        chatLog.AppendText("["+DateTime.Now.ToString("HH:mm")+"] "+speaker+"\r\n"+message+"\r\n\r\n");
        chatLog.SelectionStart=chatLog.TextLength;chatLog.ScrollToCaret();
    }

    private void StartNewChat()
    {
        chatSessionId=NewChatSessionId();
        chatLog.Clear();
        AppendChat("ASTER","New temporary conversation started. Previous server-side session remains subject to the runtime's inactivity expiry.");
        chatStatus.Text="New private session · local only";
    }

    private async Task RefreshActions(bool notifyOnNew = false)
    {
        if(isRefreshing)return;
        isRefreshing=true;
        try{
            var script=Path.Combine(root,"windows","companion-api.ps1");
            if(!File.Exists(script)){if(!notifyOnNew)Append("Windows Companion API helper is missing.");return;}
            var result=await RunPowerShell(script,30,"actions");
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
        var result=await RunPowerShell(script,30,approve?"approve":"reject",item.Id,confirmation);
        Append(result.Code==0?result.Output:"Action failed: "+result.Error);
        await RefreshActions();
    }

    private Task<(int Code,string Output,string Error)> RunPowerShell(string script,params string[] args)
        => RunPowerShell(script,600,args);

    private async Task<(int Code,string Output,string Error)> RunPowerShell(string script,int timeoutSeconds,params string[] args)
    {
        var psi=new ProcessStartInfo("powershell.exe"){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
        foreach(var arg in new[]{"-NoLogo","-NoProfile","-ExecutionPolicy","Bypass","-File",script})psi.ArgumentList.Add(arg);
        foreach(var arg in args)psi.ArgumentList.Add(arg);
        try{
            using var p=new Process{StartInfo=psi};
            p.Start();var stdout=p.StandardOutput.ReadToEndAsync();var stderr=p.StandardError.ReadToEndAsync();
            try { await p.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(Math.Clamp(timeoutSeconds,5,600))); }
            catch (TimeoutException) { try { p.Kill(entireProcessTree:true); } catch { } return (1, "", "Aster Companion operation timed out."); }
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
