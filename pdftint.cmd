@echo off
rem Same as pdftint.vbs but keeps a console window open (useful to see errors).
node "%~dp0server.js" %* --app
