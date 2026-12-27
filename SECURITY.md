# Security

## Report a problem

Please don't open a public issue for a security problem. Use [private vulnerability reporting](https://github.com/yoeni/epiktone/security/advisories/new) on GitHub, or write to contact@epikturus.space.

Say which version you use, what happens and how to repeat it. A sample file helps. This is a one-person hobby project, so there is no fixed response time and no bug bounty.

Only the latest release gets fixes.

## What is most relevant

- **Files from other people:** `.epiktone` presets, WAV cabinets, recordings and DAW projects that crash the app or DAW, or do anything besides loading.
- **The optional tone analyzer:** `analyzer/setup_analyzer.ps1` downloads Python, packages and a model. The app talks to the analyzer over the local machine only.
- **The installer and uninstaller**, which run with administrator rights.

The releases are not code-signed. Download them only from [Releases](https://github.com/yoeni/epiktone/releases) and compare the SHA-256 value given there.
