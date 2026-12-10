' Starts pdftint in its own window with no console. Drop a PDF on it to open that PDF.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
book = ""
If WScript.Arguments.Count > 0 Then book = """" & WScript.Arguments(0) & """ "
sh.Run "node """ & dir & "\server.js"" " & book & "--app", 0, False
