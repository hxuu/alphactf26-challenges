# Originality audit

Scope checked on 2026-12-10. This is a bounded public-web audit and does not establish exhaustive
uniqueness. The repository must remain private.

## Queries

- `CTF writeup SNMP credentials virtual host admin command execution reverse shell`
- `Hack The Box machine SNMP vhost 8080 credentials web admin command execution`
- `CTF snmpwalk leaked credentials vhost fuzzing reverse shell`
- `CTF package manager duplicate tar entries verifier extractor mismatch challenge`
- `"Mirror" CTF challenge "package manager" tar duplicate`
- `"AlphaCorp" "mirror" CTF challenge`
- `CTF admin maintenance runner authenticated shell feature SNMP credentials`
- `CTF "verifier" "extractor" mismatch duplicate tar entries`

## Close precedents

HTB Monitored is the closest foothold precedent. SNMP leaks service credentials, those
credentials lead into Nagios XI, and later authenticated Nagios functionality produces command
execution. Monitored adds an authentication API and SQL injection chain before administrator
command execution. Mirror instead uses direct virtual-host discovery and Jenkins' documented
administrator Script Console. Its local escalation is the signed-package verifier/extractor
mismatch.
[HTB Monitored write-up](https://xpnt0.github.io/posts/HTB-Writeup-Monitored/)

HTB Pandora uses a public SNMP walk to leak credentials and later reaches a locally hidden Pandora
FMS virtual host. Its foothold depends on credential reuse, port forwarding, SQL injection and file
upload. Mirror exposes the virtual host directly on port 8080 and requires Host-header fuzzing, then
uses the credentials for an intended administrative execution feature.
[HTB Pandora write-up](https://theopendoor.jaimecarmena.es/en/pandora.html)

HTB Mentor leaks an application credential through SNMP and reaches command execution through a
backup endpoint. Public write-ups describe that step as command injection. Mirror uses Jenkins'
administrator-only Groovy shell and executes Jenkins as the unprivileged build-agent identity.
[HTB Mentor write-up](https://forge.b7h30.com/CTF/HTB/Mentor/Mentor%20Writeup/)

Jenkins documents the Script Console as an administrator-controlled web-based Groovy shell that
can create subprocesses and execute arbitrary commands on the controller. Mirror uses that
documented capability directly, with no vulnerable Jenkins behavior.
[Jenkins Script Console documentation](https://www.jenkins.io/doc/book/managing/script-console/)

Duplicate-name verifier/extractor mismatches are a known vulnerability class. RubyGems previously
resolved duplicate tar entries differently across verification and extraction. Mirror applies the
class to a custom signed package index, a first-match manifest verifier, a last-write extractor and
a root package hook. The surrounding parser-differential hardening preserves only the deliberate
duplicate-member behavior.
[RubyGems duplicate-entry report](https://bugbounty.wiki/r/rubygems-gem-signature-forgery)

## Design decision

The foothold sequence has recognizable SNMP precedents, especially Monitored. The complete machine
chain remains materially different through direct 8080 vhost discovery, Jenkins Script Console execution,
the unprivileged build-agent boundary and the custom package-signature privilege escalation. Keep
the Jenkins presentation and package-manager escalation together. Replacing the latter
with a common sudo, SUID or PATH-hijacking step would make the overall path too close to published
machines.
