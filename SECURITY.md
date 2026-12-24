# Security

## Reporting a problem

Use GitHub's private vulnerability reporting: the **Security** tab of this repository, then **Report a
vulnerability**. Please do not open a public issue for it. Only the latest version gets fixes.

What counts: any way in which a page can control your terminal through the output, read files, or make cascadeflip
itself contact another server.

## What to know

- It opens the pages you name in a real browser, and their scripts run. Open only pages you would open yourself.
- The browser keeps its sandbox and gets an empty profile, which is deleted afterwards. Your own profile, cookies and
  passwords are not used. cascadeflip talks to it through a pipe, not a network port.
- cascadeflip itself makes one kind of request: source maps, only from the page's own server, without following
  redirects.
- The output can contain file paths from your computer. Look before you share it.
