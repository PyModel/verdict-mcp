# Gate harness tool calls with Jev hooks

Agent harnesses intercept their own tool calls: a `PreToolUse` hook sees every
proposed action before it runs and can allow, deny, or escalate it. This
source-checkout example connects that interception point to `verdict_decide`, so a
written policy — not a hand-written regex list — decides which calls are too
dangerous to run silently. The judgment happens out of band: it adds nothing to
the conversation, and every tool call that does not match the harness matcher
never pays for it.

The same runner serves Claude Code and Codex, which share the hook wire
protocol (a `PreToolUse` JSON payload on stdin, a
`hookSpecificOutput.permissionDecision` verdict on stdout). OpenCode and pi
intercept in-process; their wrappers below shell out to the same script.

## How the gate routes

Speed comes from routing, quality from the judgment; each layer only handles
what the previous one could not:

1. **The harness matcher is the free router.** Scope the hook to the tools
   worth judging (`Bash`, `Write`, `Edit`, MCP tools). Everything else never
   starts a process.
2. **Local rules defer before any model call.** `--skip` regexes match
   obviously safe shapes (`^Bash git status`), and inputs over 4,000 characters
   defer: both print nothing and exit 0, so the harness's own permission flow
   applies at zero cost.
3. **One `verdict_decide` call** — candidates `proceed`/`block`, escape hatches on,
   your policy in `priorities`, the tool call framed as untrusted facts —
   judges exactly what matched.
4. **A verdict is emitted only on a confident, valid judgment.** `deny` needs
   `block` selected with probability at or above `--block-threshold`
   (default 0.85). Everything else prints nothing and exits 0: provider
   errors, timeouts, `invalid_response`, and escapes to `investigate`/`none`
   all defer to the harness's own permission system. A Jev outage never
   blocks the agent, and the gate never fabricates an allow.

