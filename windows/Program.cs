using System.Diagnostics;
using System.Drawing;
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

internal sealed class CompanionForm : Form
{
    private readonly string root = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
    private readonly TextBox output = new() { Multiline=true, ReadOnly=true, ScrollBars=ScrollBars.Vertical, Dock=DockStyle.Fill, BackColor=Color.FromArgb(17,23,34), ForeColor=Color.Gainsboro, Font=new Font("Consolas",9) };
    public CompanionForm()
    {
        Text="Aster Companion"; MinimumSize=new Size(760,520); Size=new Size(960,660);
        BackColor=Color.FromArgb(11,16,26); ForeColor=Color.White; StartPosition=FormStartPosition.CenterScreen;
        var header=new Label { Text="ASTER  /  WINDOWS COMPANION", Dock=DockStyle.Top, Height=58, TextAlign=ContentAlignment.MiddleLeft, Padding=new Padding(18,0,0,0), Font=new Font("Segoe UI Semibold",15), ForeColor=Color.White, BackColor=Color.FromArgb(22,31,47) };
        var buttons=new FlowLayoutPanel { Dock=DockStyle.Top, Height=100, Padding=new Padding(10), BackColor=Color.FromArgb(15,22,35), WrapContents=true };
        foreach(var item in new[]{("Start","start"),("Stop","stop"),("Restart","restart"),("Status","status"),("Update","update"),("Backup","backup"),("Doctor","doctor"),("Logs","logs"),("Dashboard","dashboard"),("MCP help","mcp-help")})
        {
            var b=new Button { Text=item.Item1, Tag=item.Item2, AutoSize=true, Height=36, FlatStyle=FlatStyle.Flat, BackColor=Color.FromArgb(37,55,78), ForeColor=Color.White, Margin=new Padding(5) };
            b.Click+=async (_,_)=>await Execute((string)b.Tag!); buttons.Controls.Add(b);
        }
        Controls.Add(output); Controls.Add(buttons); Controls.Add(header);
        Shown+=async (_,_)=>await Execute("status");
    }
    private async Task Execute(string command)
    {
        if(command=="mcp-help"){Append("Configure your MCP host to launch powershell.exe -NoProfile -ExecutionPolicy Bypass -File windows\\run-aster-mcp.ps1. Start Aster once first. MCP uses local stdio.");return;}
        if(command=="logs"){var log=Path.Combine(root,"logs","aster.out.log");Append(File.Exists(log)?await File.ReadAllTextAsync(log):"No logs yet.");return;}
        if(command=="dashboard"){Process.Start(new ProcessStartInfo("http://127.0.0.1:8787"){UseShellExecute=true});return;}
        var script=Path.Combine(root,"windows","aster.ps1");
        if(!File.Exists(script)){Append("Aster scripts are missing. Extract the complete Aster Windows package.");return;}
        if(command=="setup"){Append("Run Aster.cmd setup in Command Prompt or PowerShell for hidden token input.");return;}
        var psi=new ProcessStartInfo("powershell.exe"){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
        foreach(var arg in new[]{"-NoLogo","-NoProfile","-ExecutionPolicy","Bypass","-File",script,command})psi.ArgumentList.Add(arg);
        Append("> Aster "+command);
        try{
            using var p=new Process{StartInfo=psi,EnableRaisingEvents=true};
            p.OutputDataReceived+=(_,e)=>{if(e.Data!=null)Append(e.Data);};
            p.ErrorDataReceived+=(_,e)=>{if(e.Data!=null)Append(e.Data);};
            p.Start();p.BeginOutputReadLine();p.BeginErrorReadLine();await p.WaitForExitAsync();Append("Exit code: "+p.ExitCode);
        }catch(Exception ex){Append("Companion error: "+ex.Message);}
    }
    private void Append(string text)
    {
        if(output.IsDisposed)return;
        if(output.InvokeRequired)output.BeginInvoke(()=>output.AppendText(text+Environment.NewLine));
        else output.AppendText(text+Environment.NewLine);
    }
}
