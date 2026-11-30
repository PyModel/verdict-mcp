# Security Policy

Verdict-mcp handles untrusted text and spends the operator's model endpoint budget on
every call. We take both the input boundary and the output boundary seriously.

## Supported versions

| Version | Supported |
| --- | --- |
| Latest `0.x` | Yes |
| Older releases | No |

Security fixes ship in the latest published release. Pin a version if you need stability,
but upgrade for security updates.

## Reporting a vulnerability

**Do not open a public issue.** Email **hello@pymodel.com** with:

- the affected package and version;
- a minimal reproduction or proof of concept;
- the impact you believe is possible;
- any suggested fix or mitigation;
- whether you want public credit.

We aim to acknowledge within **3 business days** and to provide a remediation plan within
**10 business days**. Please give us a reasonable window to ship a fix before public
disclosure.

## Scope

In scope:

- authentication and origin checks in the HTTP transport;
- path-token handling, concurrency limits, and request-size bounds;
- injection paths through fetched or pasted text, including model-output handling;
- argument validation gaps that bypass limits or fail-open;
- dependency vulnerabilities reachable from the server or transport library;
- secrets exposure in logs, errors, or packaged artifacts.

Out of scope:

- the security of a third-party Jev endpoint or provider you configure;
- prompt-injection content that the model reports but the harness ignores;
- denial of service from a deliberately misconfigured public bind without an auth token
  (the server refuses to start in that configuration);
- issues that require a compromised local machine or a malicious operator.

## Safe harbor

We will not pursue legal action for good-faith research that follows this policy, avoids
privacy violations and data destruction, and gives us a reasonable chance to fix the issue
before disclosure.
