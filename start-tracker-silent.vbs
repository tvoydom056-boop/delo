' Silent background launcher for Lichnoe Delo + all-day Windows activity tracker
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then
  nodeExe = "node.exe"
End If

serveScript = "c:\Users\daatva\Desktop\psyho\sites\personal-rpg\serve.mjs"
shell.CurrentDirectory = "c:\Users\daatva\Desktop\psyho\sites\personal-rpg"
shell.Run """" & nodeExe & """ """ & serveScript & """", 0, False
