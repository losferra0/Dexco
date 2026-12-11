@echo off
rem Builds the native helper with the C# compiler that ships with Windows (.NET Framework 4).
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize /target:winexe /out:"%~dp0..\src\main\native\glhelper.exe" "%~dp0..\src\main\native\glhelper.cs"
